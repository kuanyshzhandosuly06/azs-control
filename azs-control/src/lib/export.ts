// Excel және PDF экспорты (тек браузерде орындалады)
import { cellText, type Cell, type Section } from './reports'
import { fmtDate } from './format'

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_')

export async function exportExcel(filename: string, sections: Section[]) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const used = new Set<string>()
  sections.forEach((sec, i) => {
    const aoa: (string | number)[][] = [[sec.title], [], sec.head]
    const toVal = (c: Cell): string | number => (typeof c === 'string' ? c : c.n)
    sec.rows.forEach((r) => aoa.push(r.map(toVal)))
    if (sec.foot) aoa.push(sec.foot.map(toVal))
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    const widths = sec.head.map((_, ci) => ({ wch: Math.min(48, Math.max(12, ...aoa.slice(2).map((r) => String(r[ci] ?? '').length + 2))) }))
    ws['!cols'] = widths
    // сан пішімі
    const all = [...sec.rows, ...(sec.foot ? [sec.foot] : [])]
    all.forEach((r, ri) => r.forEach((c, ci) => {
      if (typeof c === 'string') return
      const addr = XLSX.utils.encode_cell({ r: ri + 3, c: ci })
      if (ws[addr]) ws[addr].z = c.k === 'money' ? '#,##0.00" ₸"' : c.k === 'liters' ? '#,##0.000" л"' : c.k === 'pct' ? '0.0"%"' : '#,##0'
    }))
    let name = (sec.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || `Бет${i + 1}`).trim()
    while (used.has(name)) name = name.slice(0, 25) + ` ${i + 1}`
    used.add(name)
    XLSX.utils.book_append_sheet(wb, ws, name)
  })
  XLSX.writeFile(wb, `${safeName(filename)}.xlsx`)
}

export const fontUrls = { regular: '/fonts/DejaVuSans.ttf', bold: '/fonts/DejaVuSans-Bold.ttf' }
let fontCache: { regular: string; bold: string } | null = null
async function loadFonts() {
  if (fontCache) return fontCache
  const toB64 = async (url: string) => {
    const buf = await (await fetch(url)).arrayBuffer()
    const bytes = new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }
  fontCache = { regular: await toB64(fontUrls.regular), bold: await toB64(fontUrls.bold) }
  return fontCache
}

export async function exportPdf(filename: string, title: string, subtitle: string, sections: Section[], opts: { landscape?: boolean } = {}) {
  const { jsPDF } = await import('jspdf')
  const autoTable = (await import('jspdf-autotable')).default
  const fonts = await loadFonts()
  const doc = new jsPDF({ orientation: opts.landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
  doc.addFileToVFS('DejaVuSans.ttf', fonts.regular)
  doc.addFont('DejaVuSans.ttf', 'DejaVu', 'normal')
  doc.addFileToVFS('DejaVuSans-Bold.ttf', fonts.bold)
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVu', 'bold')
  doc.setFont('DejaVu', 'normal')

  const W = doc.internal.pageSize.getWidth()
  doc.setFillColor(10, 19, 48)
  doc.rect(0, 0, W, 64, 'F')
  doc.setTextColor(249, 115, 22)
  doc.setFont('DejaVu', 'bold'); doc.setFontSize(11)
  doc.text('AZS CONTROL', 40, 26)
  doc.setTextColor(255, 255, 255); doc.setFontSize(16)
  doc.text(title, 40, 48)
  doc.setFont('DejaVu', 'normal'); doc.setFontSize(9); doc.setTextColor(60, 60, 60)
  doc.text(`${subtitle}   ·   Жасалған күні: ${fmtDate(new Date())}`, 40, 82)

  let y = 98
  for (const sec of sections) {
    if (y > doc.internal.pageSize.getHeight() - 120) { doc.addPage(); y = 50 }
    doc.setFont('DejaVu', 'bold'); doc.setFontSize(11); doc.setTextColor(15, 27, 66)
    doc.text(sec.title, 40, y)
    doc.setFont('DejaVu', 'normal')
    y += 8
    const body = sec.rows.map((r) => r.map(cellText))
    const foot = sec.foot ? [sec.foot.map(cellText)] : undefined
    const numericCols = sec.head.map((_, ci) => sec.rows.some((r) => typeof r[ci] !== 'string'))
    autoTable(doc, {
      startY: y,
      head: [sec.head],
      body,
      foot,
      theme: 'grid',
      margin: { left: 40, right: 40 },
      styles: { font: 'DejaVu', fontSize: 9, cellPadding: 5, lineColor: [220, 224, 232], lineWidth: 0.5 },
      headStyles: { fillColor: [15, 27, 66], textColor: 255, font: 'DejaVu', fontStyle: 'bold' },
      footStyles: { fillColor: [255, 241, 230], textColor: [20, 20, 20], font: 'DejaVu', fontStyle: 'bold' },
      columnStyles: Object.fromEntries(numericCols.map((isNum, ci) => [ci, { halign: isNum ? 'right' : 'left' }])),
      didParseCell: (d) => {
        if (d.section === 'body') {
          const c = sec.rows[d.row.index]?.[d.column.index]
          if (c && typeof c !== 'string' && c.tone) d.cell.styles.textColor = c.tone === 'loss' ? [200, 30, 30] : [20, 130, 60]
        }
      },
    })
    // @ts-expect-error lastAutoTable jspdf-autotable қосады
    y = doc.lastAutoTable.finalY + 22
  }
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120)
    doc.text(`${i} / ${pages}`, W - 70, doc.internal.pageSize.getHeight() - 20)
    doc.text('AZS CONTROL · құпия қаржылық құжат', 40, doc.internal.pageSize.getHeight() - 20)
  }
  doc.save(`${safeName(filename)}.pdf`)
}

/** Чек (кішкентай PDF): сатылым немесе қарыз төлемі */
export async function exportReceipt(filename: string, title: string, lines: [string, string][], total?: [string, string]) {
  const { jsPDF } = await import('jspdf')
  const fonts = await loadFonts()
  const h = 150 + lines.length * 18 + (total ? 40 : 0)
  const doc = new jsPDF({ unit: 'pt', format: [226, h] })
  doc.addFileToVFS('DejaVuSans.ttf', fonts.regular); doc.addFont('DejaVuSans.ttf', 'DejaVu', 'normal')
  doc.addFileToVFS('DejaVuSans-Bold.ttf', fonts.bold); doc.addFont('DejaVuSans-Bold.ttf', 'DejaVu', 'bold')
  let y = 28
  doc.setFont('DejaVu', 'bold'); doc.setFontSize(13); doc.text('AZS CONTROL', 113, y, { align: 'center' })
  y += 18; doc.setFontSize(10); doc.text(title, 113, y, { align: 'center' })
  y += 8; doc.setFont('DejaVu', 'normal'); doc.setFontSize(8); doc.text(fmtDate(new Date()), 113, y + 10, { align: 'center' })
  y += 24; doc.setLineDashPattern([2, 2], 0); doc.line(12, y, 214, y)
  y += 16; doc.setFontSize(9)
  for (const [k, v] of lines) { doc.text(k, 14, y); doc.text(v, 212, y, { align: 'right' }); y += 18 }
  if (total) { doc.line(12, y - 6, 214, y - 6); y += 10; doc.setFont('DejaVu', 'bold'); doc.setFontSize(11); doc.text(total[0], 14, y); doc.text(total[1], 212, y, { align: 'right' }); y += 26 }
  doc.setFont('DejaVu', 'normal'); doc.setFontSize(8); doc.text('Рақмет!', 113, y, { align: 'center' })
  doc.save(`${safeName(filename)}.pdf`)
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}
