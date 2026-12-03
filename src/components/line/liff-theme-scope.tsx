'use client';

import { createContext, useContext, useMemo } from 'react';
import { Box, ThemeProvider } from '@mui/material';
import { createAppTheme } from '@/theme/mui-theme';
import { LIFF_FONT_FAMILIES } from '@/lib/liff-theme/fonts';
import { DEFAULT_LIFF_THEME, buildLiffPalette, isHexColor, type LiffBranding } from '@/lib/liff-theme/liff-theme';

const DEFAULT_BRANDING: LiffBranding = { theme: DEFAULT_LIFF_THEME, logoUrl: null };

const LiffBrandingContext = createContext<LiffBranding>(DEFAULT_BRANDING);

/** The current shop's LIFF branding (logo, header style); the system default outside a scope. */
export function useLiffBranding(): LiffBranding {
  return useContext(LiffBrandingContext);
}

/**
 * Pins every LIFF screen to the light theme, tinted with the shop's own colour
 * and font when it has set them.
 *
 * The root `MuiAppProvider` follows the customer's saved portal preference or
 * their OS setting, but the LIFF booking flow is designed light-only and is
 * opened by customers who never chose a mode. The wrapper also paints its own
 * background and `color-scheme` because the root `CssBaseline` (and native
 * controls such as the date picker) would otherwise still render dark.
 *
 * @param branding - Shop theme + logo from the server layout; omit for the system look.
 */
export function LiffThemeScope({ children, branding }: { children: React.ReactNode; branding?: LiffBranding }) {
  const active = branding ?? DEFAULT_BRANDING;
  const { color, font } = active.theme;
  const fontFamily = LIFF_FONT_FAMILIES[font] ?? LIFF_FONT_FAMILIES.kanit;
  const theme = useMemo(
    () =>
      createAppTheme('light', {
        // Re-checked here so only a strict #RRGGBB can ever reach the stylesheet.
        primary: isHexColor(color) ? buildLiffPalette(color) : undefined,
        fontFamily: font === 'kanit' ? undefined : fontFamily,
      }),
    [color, font, fontFamily],
  );
  return (
    <LiffBrandingContext.Provider value={active}>
      <ThemeProvider theme={theme}>
        <Box
          sx={{
            minHeight: '100dvh',
            bgcolor: 'background.default',
            color: 'text.primary',
            colorScheme: 'light',
            // Plain (non-MUI) text inherits from <body>, which carries the app font.
            fontFamily,
          }}
        >
          {children}
        </Box>
      </ThemeProvider>
    </LiffBrandingContext.Provider>
  );
}
