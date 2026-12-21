import { HolidaysCrud } from '@/components/forms/holidays-crud';
import { CatalogPageShell } from '@/components/forms/catalog-page-shell';

export default function HolidaysPage() {
  return (
    <CatalogPageShell page="holidays" title="Holidays">
      <HolidaysCrud />
    </CatalogPageShell>
  );
}
