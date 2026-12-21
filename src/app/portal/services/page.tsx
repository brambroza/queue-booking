import { CatalogPageShell } from '@/components/forms/catalog-page-shell';
import { ServicesCrud } from '@/components/forms/services-crud';

export default function ServicesPage() {
  return (
    <CatalogPageShell page="services" title="Services">
      <ServicesCrud />
    </CatalogPageShell>
  );
}
