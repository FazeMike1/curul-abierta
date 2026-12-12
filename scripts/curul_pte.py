"""Lectura de la ejecución mensual oficial del PGN para ambas cámaras."""
from copy import deepcopy
from datetime import datetime, timezone
from html.parser import HTMLParser
from io import BytesIO
import math
import re
import threading
import time
import unicodedata
from urllib.parse import urljoin, urlparse
from zoneinfo import ZoneInfo

import requests
from openpyxl import load_workbook

_MONTHS = ('enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
           'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre')
_HOSTS = {'www.pte.gov.co', 'pte.gov.co'}
_CACHE_SECONDS = 1800
_last_good = None
_last_success = 0.0
_lock = threading.Lock()


def _norm(value):
    text = unicodedata.normalize('NFKD', str(value or ''))
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return ' '.join(text.casefold().split())


class _Anchors(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.href = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.href = dict(attrs).get('href')
            self.parts = []

    def handle_data(self, data):
        if self.href is not None:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == 'a' and self.href is not None:
            self.links.append((' '.join(self.parts), self.href))
            self.href = None


def _safe_url(base, href):
    url = urljoin(base, href)
    parts = urlparse(url)
    if parts.scheme != 'https' or parts.hostname not in _HOSTS or parts.username or parts.password or parts.port not in (None, 443):
        raise ValueError('Enlace fuera del dominio oficial PTE')
    return url


def _get(session, url):
    for _ in range(5):
        url = _safe_url(url, url)
        response = session.get(url, timeout=(8, 25), allow_redirects=False)
        if response.is_redirect:
            url = _safe_url(url, response.headers['Location'])
            continue
        response.raise_for_status()
        return response
    raise ValueError('Demasiadas redirecciones PTE')


def _links(response):
    parser = _Anchors()
    parser.feed(response.text)
    return parser.links


def _find_workbook(session, year, month, index):
    name = _MONTHS[month - 1]
    month_links = [href for text, href in _links(index)
                   if _norm(text) == name and re.search(r'/view/\d+', urlparse(href).path)]
    if not month_links:
        return None
    if len(month_links) != 1:
        raise ValueError('Carpeta mensual PTE ambigua')
    folder = _get(session, _safe_url(index.url, month_links[0]))
    matches = [href for text, href in _links(folder)
               if 'cuadros informe de ejecucion' in _norm(text)
               and name in _norm(text)
               and re.search(r'/view_file/\d+', urlparse(href).path)]
    if not matches:
        return None
    if len(matches) != 1:
        raise ValueError('Informe mensual PTE ambiguo')
    detail = _get(session, _safe_url(folder.url, matches[0]))
    downloads = [href for text, href in _links(detail)
                 if _norm(text) == 'descargar' and '/documents/d/pte/' in urlparse(href).path
                 and name in _norm(urlparse(href).path)]
    if len(downloads) != 1:
        raise ValueError('Descarga mensual PTE ausente o ambigua')
    return _safe_url(detail.url, downloads[0])


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        raise ValueError('Importe PTE inválido')
    return value


def _parse_workbook(content, year, month):
    wb = load_workbook(BytesIO(content), read_only=True, data_only=True)
    try:
        if 'CUA1' not in wb or 'CUA7' not in wb:
            raise ValueError('El libro PTE no contiene CUA1 y CUA7')
        first = wb['CUA1'].iter_rows(min_row=1, max_row=12, max_col=3, values_only=True)
        title = ' '.join(_norm(cell) for row in first for cell in row if cell is not None)
        if not re.search(r'\bacumulada a\s+' + _MONTHS[month - 1] + r'\s+' + str(year) + r'\b', title):
            raise ValueError('El período del libro PTE no coincide con la carpeta')
        sheet = wb['CUA7']
        unit = _norm(sheet.cell(4, 1).value)
        headers = [_norm(sheet.cell(5, col).value) for col in (1, 2, 4, 5)]
        if unit != 'cifras en pesos' or headers != ['entidad/detalle', 'apropiacion vigente', 'obligacion', 'pago']:
            raise ValueError('Encabezados o unidades PTE no reconocidos')
        labels = {
            'gastos de personal': 'personal',
            'adquisicion de bienes y servicios': 'bienes',
            'transferencias': 'transferencias',
            'gastos por tributos, multas, sanciones e intereses de mora': 'tributos',
            'servicio de la deuda': 'deuda',
            'inversion': 'inversion',
        }
        result = {}
        chamber = None
        inside = False
        for row in sheet.iter_rows(min_row=6, max_col=5, values_only=True):
            raw = str(row[0] or '').strip()
            label = _norm(raw)
            if label == 'congreso de la republica':
                inside = True
                continue
            if not inside or not raw:
                continue
            entity = re.match(r'^(\d{6})\s+', label)
            if entity:
                code = entity.group(1)
                if code not in ('010101', '010102'):
                    if result:
                        break
                    continue
                chamber = 'senado' if code == '010101' else 'camara'
                if chamber in result or (chamber == 'senado' and 'senado' not in label) or (chamber == 'camara' and 'camara' not in label):
                    raise ValueError('Entidad PTE duplicada o inesperada')
                result[chamber] = {'budget': _number(row[1]), 'obligated': _number(row[3]),
                                   'paid': _number(row[4]), 'rubros': {}}
                continue
            if chamber and raw.isupper() and re.fullmatch(r'[^\W\d_][^\d]*', raw, re.UNICODE):
                break
            if chamber and label in labels:
                key = labels[label]
                rubros = result[chamber]['rubros']
                if key in rubros:
                    raise ValueError('Rubro PTE duplicado')
                rubros[key] = _number(row[3])
        if set(result) != {'senado', 'camara'}:
            raise ValueError('Faltan entidades del Congreso en PTE')
        for data in result.values():
            rubros = data['rubros']
            if not {'personal', 'bienes', 'transferencias', 'tributos', 'inversion'} <= rubros.keys():
                raise ValueError('Faltan rubros principales PTE')
            rubros.setdefault('deuda', 0)
            if data['budget'] <= 0 or abs(sum(rubros.values()) - data['obligated']) > 1:
                raise ValueError('Los rubros PTE no concuerdan con el total obligado')
        return result
    finally:
        wb.close()


def _fetch_budget():
    today = datetime.now(ZoneInfo('America/Bogota'))
    year, month = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
    indexes = {}
    with requests.Session() as session:
        session.headers.update({'User-Agent': 'CurulAbierta/1.0 (consulta publica presupuestal)'})
        for _ in range(24):
            if year not in indexes:
                url = f'https://www.pte.gov.co/es/seguimiento-a-la-ejecuci%C3%B3n-de-gastos-{year}'
                response = _get(session, url)
                indexes[year] = response
            source = _find_workbook(session, year, month, indexes[year])
            if source:
                workbook = _get(session, source)
                if len(workbook.content) > 20_000_000:
                    raise ValueError('Libro PTE demasiado grande')
                data = _parse_workbook(workbook.content, year, month)
                return {'year': year, 'month': month,
                        'checkedAt': datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
                        'state': 'live', 'source': source, **data}
            month -= 1
            if month == 0:
                year, month = year - 1, 12
    raise ValueError('No se encontró un informe mensual PTE reciente')


def load_budget():
    """Devuelve el último informe validado; conserva el último bueno si falla PTE."""
    global _last_good, _last_success
    with _lock:
        if _last_good is not None and time.monotonic() - _last_success < _CACHE_SECONDS:
            return deepcopy(_last_good)
        try:
            data = _fetch_budget()
        except Exception:
            if _last_good is None:
                raise
            data = deepcopy(_last_good)
            data['state'] = 'cached'
            return data
        _last_good = deepcopy(data)
        _last_success = time.monotonic()
        return data
