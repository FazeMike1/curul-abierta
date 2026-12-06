/* Selección piloto con evidencia institucional y fecha de consulta explícita. */
window.CURUL_OBLIGACIONES = {
  checkedAt: "2026-12-05",
  cases: [
    {
      id: "fondo-milagro-informe",
      title: "Informes mensuales sobre los recursos del Fondo Milagro",
      law: "Ley 2642 de 2026",
      article: "Artículo 6",
      topic: "Control fiscal",
      summary: "La ley establece el envío de un informe consolidado mensual sobre los recursos de 2026 del Fondo Milagro y su uso.",
      owner: "Gerencia del Fondo Milagro",
      deadline: "Dentro de los primeros 15 días calendario del mes siguiente.",
      expected: "Informe consolidado a las comisiones terceras y cuartas de Senado y Cámara, con copia a la Contraloría y la Procuraduría. Debe permitir revisar disponibilidad, distribución territorial, contratos y pagos, y resultados físicos y monetarios.",
      status: "Informe público no localizado",
      limits: "En la revisión del 5 de diciembre de 2026 se consultó la página pública del negocio fiduciario. No se identificó allí un informe mensual consolidado. Esta consulta no determina si el informe se entregó por otro canal ni establece su primer vencimiento.",
      timeline: [
        { date: "2026-12-01", title: "Sanción de la ley", detail: "El artículo 6 contempla el informe mensual sobre los recursos del Fondo Milagro.", source: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf#page=4", label: "Ley firmada · Presidencia" },
        { date: "2026-12-05", title: "Consulta de documentos públicos", detail: "La página fiduciaria incluye documentación administrativa del negocio. La revisión de esa página no identificó un informe mensual consolidado.", source: "https://fiducoldex.com.co/negocios-fiduciarios/fondo-milagro", label: "Fiducoldex" }
      ],
      evidence: [
        { kind: "Norma", title: "Artículo 6 de la Ley 2642 de 2026", detail: "El texto firmado establece destinatarios, frecuencia y contenido del informe. El artículo continúa en la página siguiente.", source: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf#page=4" },
        { kind: "Documento administrativo", title: "Contrato de fiducia del Fondo Milagro", detail: "Contrato de fiducia mercantil 116-2026 / MinHacienda 6.001-2026. Es documentación administrativa del negocio.", source: "https://fiducoldex.com.co/sites/default/files/pdf/CONTRATO%20DE%20FIDUCIA%20MERCANTIL%206.001-2026%20-%20FDX%20No.%20116-2026.pdf" },
        { kind: "Documento administrativo", title: "Acta de inicio de la fiducia", detail: "Documento de inicio del contrato fiduciario.", source: "https://fiducoldex.com.co/sites/default/files/pdf/Acta%20de%20Inicio%20Contrato%20Fiducia%20Mercantil%206.001-2026%20-%20Fiducoldex%20-%20signed.pdf" },
        { kind: "Manual operativo", title: "Rendición de cuentas del Fondo", detail: "El manual prevé informes internos y divulgación pública periódica. Estos documentos tienen un alcance distinto al informe a las comisiones previsto en el artículo 6.", source: "https://fiducoldex.com.co/sites/default/files/pdf/2.%20Manual%20operativo.pdf#page=23" }
      ],
      refs: [
        { label: "Texto firmado de la Ley 2642", url: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf#page=4" },
        { label: "Documentos públicos de Fiducoldex", url: "https://fiducoldex.com.co/negocios-fiduciarios/fondo-milagro" },
        { label: "Contrato de fiducia mercantil", url: "https://fiducoldex.com.co/sites/default/files/pdf/CONTRATO%20DE%20FIDUCIA%20MERCANTIL%206.001-2026%20-%20FDX%20No.%20116-2026.pdf" },
        { label: "Acta de inicio", url: "https://fiducoldex.com.co/sites/default/files/pdf/Acta%20de%20Inicio%20Contrato%20Fiducia%20Mercantil%206.001-2026%20-%20Fiducoldex%20-%20signed.pdf" },
        { label: "Manual operativo del Fondo", url: "https://fiducoldex.com.co/sites/default/files/pdf/2.%20Manual%20operativo.pdf#page=23" }
      ],
      recordIds: ["ley-2642-adicion-presupuestal-2026"]
    },
    {
      id: "aire-reintegro",
      title: "Registro y reintegro de recursos al Fondo Empresarial",
      law: "Ley 2642 de 2026",
      article: "Artículo 7",
      topic: "Energía",
      summary: "El artículo prevé recursos para Air-e y el registro de los montos efectivamente desembolsados como obligación a favor del Fondo Empresarial.",
      owner: "Air-e registra la obligación. La Superintendencia de Servicios Públicos Domiciliarios realiza el seguimiento y la recuperación a favor del Fondo Empresarial.",
      deadline: "El artículo consultado no fija un plazo específico de reintegro.",
      expected: "Verificar el registro por Air-e de la obligación por el monto realmente desembolsado y el seguimiento y recuperación a cargo de la Superintendencia a favor del Fondo Empresarial.",
      status: "Seguimiento pendiente",
      limits: "El monto autorizado de hasta $1,2 billones no representa, por sí mismo, un desembolso ni un reintegro efectivamente realizado. En las fuentes revisadas para esta ficha no se identificó un reporte verificable del monto transferido o reintegrado. El estado de esas operaciones queda pendiente de verificación.",
      metrics: [
        { label: "Monto autorizado hasta", value: "$1,2 billones COP", note: "Tope previsto por la norma, sujeto a comprobación de los desembolsos efectivos." }
      ],
      timeline: [
        { date: "2026-12-01", title: "Sanción de la ley", detail: "El artículo 7 establece la disposición sobre los recursos y la obligación a favor del Fondo Empresarial.", source: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf#page=5", label: "Ley firmada · Presidencia" }
      ],
      evidence: [
        { kind: "Norma", title: "Artículo 7 de la Ley 2642 de 2026", detail: "Fuente primaria para contrastar el tope autorizado y las condiciones del registro de la obligación.", source: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf#page=5" }
      ],
      refs: [
        { label: "Texto firmado de la Ley 2642", url: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf#page=5" }
      ],
      recordIds: ["ley-2642-adicion-presupuestal-2026"]
    },
    {
      id: "catastro-multiproposito",
      title: "Actualización del catastro multipropósito",
      law: "Ley 2294 de 2023 · Plan Nacional de Desarrollo 2022–2026",
      article: "Bases del Plan Nacional de Desarrollo",
      topic: "Catastro",
      summary: "Seguimiento a la meta del Plan Nacional de Desarrollo de alcanzar el 70 % del territorio nacional con información catastral actualizada.",
      owner: "Instituto Geográfico Agustín Codazzi y gestores catastrales",
      deadline: "Meta del período 2022–2026.",
      expected: "Actualización catastral progresiva hasta cubrir el 70 % del área del territorio nacional, según la meta institucional.",
      status: "Avance documentado",
      limits: "La medición tiene corte al 1 de enero de 2026. Es un dato de seguimiento en esa fecha y no representa el resultado final del período ni la cobertura actualizada a la fecha de consulta.",
      metrics: [
        { label: "Área con información catastral actualizada", value: "38,93 %", note: "Porcentaje del territorio nacional al 1 de enero de 2026." },
        { label: "Avance frente a la meta", value: "55,61 %", note: "Avance hacia la meta del 70 %, medido al 1 de enero de 2026." },
        { label: "Meta del plan", value: "70 %", note: "Porcentaje del territorio nacional con información catastral actualizada." }
      ],
      timeline: [
        { date: "2023-05-19", title: "Plan Nacional de Desarrollo 2022–2026", detail: "La Ley 2294 de 2023 expidió el plan nacional para el período.", source: "https://www.igac.gov.co/node/19468", label: "IGAC" },
        { date: "2026-01-01", title: "Corte del indicador", detail: "El informe del IGAC registra 38,93 % de territorio con información catastral actualizada y un avance del 55,61 % frente a la meta.", source: "https://www.igac.gov.co/sites/default/files/transparencia/planeacionypresupuesto/Informe%20Seguimiento%20Sinergia%20y%20Sisconpes.pdf#page=6", label: "Informe de seguimiento · IGAC" }
      ],
      evidence: [
        { kind: "Seguimiento", title: "Informe de seguimiento Sinergia y Sisconpes", detail: "Indicador y avance reportados por el IGAC con corte al 1 de enero de 2026.", source: "https://www.igac.gov.co/sites/default/files/transparencia/planeacionypresupuesto/Informe%20Seguimiento%20Sinergia%20y%20Sisconpes.pdf#page=6" },
        { kind: "Meta institucional", title: "Catastro multipropósito", detail: "La página del IGAC presenta la meta del 70 % de actualización catastral del territorio.", source: "https://www.igac.gov.co/node/19468" }
      ],
      refs: [
        { label: "Informe de seguimiento del IGAC", url: "https://www.igac.gov.co/sites/default/files/transparencia/planeacionypresupuesto/Informe%20Seguimiento%20Sinergia%20y%20Sisconpes.pdf#page=6" },
        { label: "Balance de resultados 2025 del DNP", url: "https://colaboracion.dnp.gov.co/sites/CDDNP/Sinergia/2026/Balance_de_resultados_2025_web.pdf#page=14" }
      ],
      recordIds: ["balance-pnd-2025"]
    }
  ]
};
