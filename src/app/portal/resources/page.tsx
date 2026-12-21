import { CatalogPageShell } from '@/components/forms/catalog-page-shell';
import { ResourcesCrud } from '@/components/forms/resources-crud';

export default function ResourcesPage() {
  return (
    <CatalogPageShell page="resources" title="Resources">
      <ResourcesCrud />
    </CatalogPageShell>
  );
}
