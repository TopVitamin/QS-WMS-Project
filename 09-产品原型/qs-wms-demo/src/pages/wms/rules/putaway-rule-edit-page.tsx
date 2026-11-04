import { useParams } from 'react-router'
import { PutawayRuleFormPage } from './putaway-rule-form-page'

export function PutawayRuleEditPage() {
  const { code } = useParams<{ code: string }>()
  return <PutawayRuleFormPage key={code} mode="edit" code={code} />
}
