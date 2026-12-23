'use client'
import { PageHeader } from '@/components/ui'
import DayReport from '@/components/DayReport'

export default function DayReportPage() {
  return (
    <>
      <PageHeader title="Күндік есеп" subtitle="Әр колонканың кешегі және бүгінгі цифры: литр, сома, Kaspi Gold, қарыз, қолма-қол" />
      <DayReport />
    </>
  )
}
