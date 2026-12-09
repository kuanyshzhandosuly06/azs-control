'use client'
import { Card } from './ui'
import Icon from './Icon'
import { cellText, type Section } from '@/lib/reports'
import { exportExcel, exportPdf } from '@/lib/export'
import { useToast } from '@/lib/hooks'

export function SectionTable({ section }: { section: Section }) {
  const isNum = section.head.map((_, i) => section.rows.some((r) => typeof r[i] !== 'string'))
  const td = (c: any, i: number) => {
    const tone = typeof c !== 'string' && c.tone ? (c.tone === 'loss' ? 'text-loss' : 'text-profit') : ''
    return <td key={i} className={`${isNum[i] ? 'num' : ''} ${tone} ${i === 0 ? 'font-medium' : ''}`}>{cellText(c)}</td>
  }
  return (
    <Card title={section.title}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr>{section.head.map((h, i) => <th key={i} className={isNum[i] ? 'num' : ''}>{h}</th>)}</tr></thead>
          <tbody>{section.rows.map((r, ri) => <tr key={ri}>{r.map(td)}</tr>)}</tbody>
          {section.foot && <tfoot><tr className="bg-accent-soft font-bold">{section.foot.map((c, i) => <td key={i} className={`px-3 py-2.5 ${isNum[i] ? 'num' : ''}`}>{cellText(c)}</td>)}</tr></tfoot>}
        </table>
      </div>
    </Card>
  )
}

export function ExportButtons({ name, title, subtitle, sections, landscape }: { name: string; title: string; subtitle: string; sections: Section[]; landscape?: boolean }) {
  const toast = useToast()
  return (
    <>
      <button className="btn-ghost" onClick={() => exportExcel(name, sections).catch(() => toast('err', 'Excel жасау мүмкін болмады'))}><Icon name="download" className="h-4 w-4" /> Excel</button>
      <button className="btn-ghost" onClick={() => exportPdf(name, title, subtitle, sections, { landscape }).catch(() => toast('err', 'PDF жасау мүмкін болмады'))}><Icon name="download" className="h-4 w-4" /> PDF</button>
    </>
  )
}
