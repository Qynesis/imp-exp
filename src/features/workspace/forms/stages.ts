/** Customs stages in order, with the words shown on their buttons (exin-be trade-calc.ts CUSTOMS_STAGES). */
export const CUSTOMS_STAGES: { key: 'docs' | 'boe' | 'assess' | 'duty' | 'exam' | 'release'; label: string }[] = [
  { key: 'docs', label: 'Documents ready' }, { key: 'boe', label: 'Bill of Entry submitted' }, { key: 'assess', label: 'Assessment done' },
  { key: 'duty', label: 'Duty and taxes paid' }, { key: 'exam', label: 'Goods examined' }, { key: 'release', label: 'Released by customs' },
]
