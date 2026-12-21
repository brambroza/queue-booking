import { CatalogPageShell } from '@/components/forms/catalog-page-shell';
import { BranchesCrud } from '@/components/forms/branches-crud';

export default function BranchesPage() {
  return (
    <CatalogPageShell page="branches" title="Branches">
      <BranchesCrud />
    </CatalogPageShell>
  );
}
