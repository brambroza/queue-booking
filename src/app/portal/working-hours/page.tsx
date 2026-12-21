import { CatalogPageShell } from '@/components/forms/catalog-page-shell';
import { WorkingHoursCrud } from '@/components/forms/working-hours-crud';

export default function WorkingHoursPage() {
  return (
    <CatalogPageShell page="working_hours" title="Working Hours">
      <WorkingHoursCrud />
    </CatalogPageShell>
  );
}
