import s from '@/components/Skeleton.module.css'

export function Skeleton({
  width = '5ch',
  height = '0.78em',
}: {
  width?: string
  height?: string
}) {
  return <span aria-hidden className={s.shape} style={{ width, height }} />
}

export function SkeletonRows({ count, icon = false }: { count: number; icon?: boolean }) {
  return (
    <div aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <div className={s.row} key={index}>
          {icon && <Skeleton width="34px" height="34px" />}
          <div className={s.lines}>
            <Skeleton width={index % 2 ? '42%' : '58%'} />
            <Skeleton width={index % 2 ? '72%' : '62%'} height="0.55em" />
          </div>
          <Skeleton />
        </div>
      ))}
    </div>
  )
}
