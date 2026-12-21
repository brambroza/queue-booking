import { CatalogPageShell } from '@/components/forms/catalog-page-shell';
import { SettingsCrud } from '@/components/forms/settings-crud';
import { GoogleCalendarSettings } from '@/components/forms/google-calendar-settings';
import { ShowcaseSettingsCard } from '@/components/showcase/showcase-settings-card';

export default function SettingsPage() {
  return (
    <CatalogPageShell page="settings" title="Settings">
      <div className="space-y-4">
        <GoogleCalendarSettings />
        <SettingsCrud />
        <ShowcaseSettingsCard />
      </div>
    </CatalogPageShell>
  );
}
