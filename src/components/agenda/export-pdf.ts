import jsPDF from "jspdf";
import { STATUS_COMPROMISSO, fmtHora, type Item, type Profissional, type Servico } from "./shared";

type Opcoes = {
  itens: Item[];
  servicos: Servico[];
  profissionais: Profissional[];
  filtrosResumo: string[];
  titulo?: string;
  locale?: string;
  lang?: string;
};

const AZUL: [number, number, number] = [11, 34, 254];
const CINZA: [number, number, number] = [110, 116, 134];
const LINHA: [number, number, number] = [226, 229, 238];

export function exportarCompromissosPdf({ itens, servicos, profissionais, filtrosResumo, titulo, locale, lang }: Opcoes) {
  const pick = (es: string, pt: string, en: string) => (lang === "pt" ? pt : lang === "en" ? en : es);
  const safeLocale = locale || undefined;
  const reportTitle = titulo || pick("Reporte de Citas", "Relatório de Compromissos", "Appointments Report");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const larg = doc.internal.pageSize.getWidth();
  const alt = doc.internal.pageSize.getHeight();
  const M = 28;
  const geradoEm = new Date().toLocaleString(safeLocale, { dateStyle: "short", timeStyle: "short" });

  const ordenados = itens.slice().sort((a, b) => a.agendado_para.localeCompare(b.agendado_para));

  const util = larg - M * 2;
  const pesos = [
    { k: "data", label: pick("Fecha", "Data", "Date"), p: 0.085 },
    { k: "hora", label: pick("Hora", "Hora", "Time"), p: 0.055 },
    { k: "contato", label: pick("Contacto", "Contato", "Contact"), p: 0.215 },
    { k: "telefone", label: pick("Teléfono", "Telefone", "Phone"), p: 0.145 },
    { k: "tipo", label: pick("Servicio / Título", "Serviço / Título", "Service / Title"), p: 0.215 },
    { k: "resp", label: pick("Responsable", "Responsável", "Owner"), p: 0.145 },
    { k: "status", label: pick("Estado", "Status", "Status"), p: 0.14 },
  ] as const;
  const cols = pesos.map((c) => ({ ...c, w: util * c.p }));
  const PAD = 4;


  function cortar(txt: string, largura: number) {
    const max = largura - PAD * 2;
    if (doc.getTextWidth(txt) <= max) return txt;
    let s = txt;
    while (s.length > 1 && doc.getTextWidth(`${s}…`) > max) s = s.slice(0, -1);
    return `${s}…`;
  }

  let y = 0;

  function cabecalho(primeira: boolean) {
    if (primeira) {
      doc.setFillColor(...AZUL);
      doc.rect(0, 0, larg, 78, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text(reportTitle, M, 38);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(`${pick("Generado el", "Gerado em", "Generated on")} ${geradoEm} · ${ordenados.length} ${pick("cita(s)", "compromisso(s)", "appointment(s)")}`, M, 56);
      y = 100;
      if (filtrosResumo.length) {
        doc.setTextColor(...CINZA);
        doc.setFontSize(9);
        const txt = doc.splitTextToSize(`${pick("Filtros", "Filtros", "Filters")}: ${filtrosResumo.join(" · ")}`, larg - M * 2);
        doc.text(txt, M, y);
        y += txt.length * 12 + 8;
      }
    } else {
      y = 48;
    }
  }

  function cabecalhoTabela() {
    doc.setFillColor(244, 245, 249);
    doc.rect(M, y - 12, larg - M * 2, 20, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(60, 64, 80);
    let x = M;
    for (const c of cols) {
      const ultima = c.k === "status";
      if (ultima) doc.text(cortar(c.label.toUpperCase(), c.w), x + c.w - PAD, y + 2, { align: "right" });
      else doc.text(cortar(c.label.toUpperCase(), c.w), x + PAD, y + 2);
      x += c.w;
    }
    y += 20;
  }

  function novaPagina() {
    doc.addPage();
    cabecalho(false);
    cabecalhoTabela();
  }

  function garantirEspaco(h: number) {
    if (y + h > alt - 50) novaPagina();
  }

  cabecalho(true);
  cabecalhoTabela();

  let diaAtual = "";
  for (const i of ordenados) {
    const d = new Date(i.agendado_para);
    const dia = d.toLocaleDateString(safeLocale, { day: "2-digit", month: "2-digit", year: "2-digit" });
    garantirEspaco(20);
    const st = STATUS_COMPROMISSO[i.status];
    const valores: Record<string, string> = {
      data: dia === diaAtual ? "" : dia,
      hora: fmtHora(i.agendado_para),
      contato: i.nome_lead || pick("Sin nombre", "Sem nome", "Unnamed"),
      telefone: i.numero || "—",
      tipo: servicos.find((s) => s.id === i.servico_id)?.nome || i.titulo || "—",
      resp: profissionais.find((p) => p.user_id === i.profissional_id)?.nome || "—",
      status: st?.label || i.status,
    };
    diaAtual = dia;
    let x = M;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(35, 38, 50);
    for (const c of cols) {
      if (c.k === "data" || c.k === "hora") doc.setFont("helvetica", "bold");
      const txt = cortar(valores[c.k] ?? "—", c.w);
      if (c.k === "status") doc.text(txt, x + c.w - PAD, y + 3, { align: "right" });
      else doc.text(txt, x + PAD, y + 3);
      if (c.k === "data" || c.k === "hora") doc.setFont("helvetica", "normal");
      x += c.w;
    }
    y += 16;
    doc.setDrawColor(...LINHA);
    doc.line(M, y - 7, larg - M, y - 7);
  }


  if (ordenados.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...CINZA);
    doc.text(
      pick(
        "No se encontraron citas para los filtros seleccionados.",
        "Nenhum compromisso encontrado para os filtros selecionados.",
        "No appointments found for the selected filters.",
      ),
      M,
      y + 10,
    );
  }

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINHA);
    doc.line(M, alt - 38, larg - M, alt - 38);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...CINZA);
    doc.text(pick("Capiconversa · Agenda", "Capiconversa · Central de Agendamentos", "Capiconversa · Appointments"), M, alt - 24);
    doc.text(`${pick("Página", "Página", "Page")} ${p} ${pick("de", "de", "of")} ${total}`, larg - M, alt - 24, { align: "right" });
  }

  doc.save(`${pick("citas", "compromissos", "appointments")}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
