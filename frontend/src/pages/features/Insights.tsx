import { PageHeader } from '../../components/ui'
import { DatasetSection } from '../Analytics'

export default function Insights() {
  return (
    <div>
      <PageHeader title="Historical Insights" subtitle="From the bundled Open-Meteo dataset. Used for analysis and risk-engine testing only — never as a route forecast." />
      <DatasetSection />
    </div>
  )
}
