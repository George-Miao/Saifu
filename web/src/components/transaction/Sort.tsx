import {
  ArrowDown01,
  ArrowDown10,
  ArrowDownAZ,
  ArrowDownNarrowWide,
  ArrowDownWideNarrow,
  ArrowDownZA,
} from 'lucide-react'
import { ChoiceMenu } from '@/components/ChoiceMenu'
import type { TransactionOrder } from '@/utils/ledger'

const choices = {
  newest: { label: 'Newest first', Icon: ArrowDownWideNarrow },
  oldest: { label: 'Oldest first', Icon: ArrowDownNarrowWide },
  largest: { label: 'Largest amount', Icon: ArrowDown10 },
  smallest: { label: 'Smallest amount', Icon: ArrowDown01 },
  nameAsc: { label: 'Name A to Z', Icon: ArrowDownAZ },
  nameDesc: { label: 'Name Z to A', Icon: ArrowDownZA },
}

export type TransactionSortProps = {
  value: TransactionOrder
  onChange: (order: TransactionOrder) => void
}

export function TransactionSort(props: TransactionSortProps) {
  return <ChoiceMenu label="Sort transactions" choices={choices} {...props} />
}
