'use client';

import Link from 'next/link';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';

const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://queuebooking.com';

/** `/portal/rich-menu-guide`: short guide for a hand-made rich menu. */
export default function RichMenuGuidePage() {
  const { t } = useTranslation('portalSettings');
  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h5" fontWeight={800}>Rich Menu Guide</Typography>
        <Typography variant="body2" color="text.secondary">
          {t('rmg.subtitle')}
        </Typography>
      </Box>

      <Alert
        severity="info"
        action={<Button component={Link} href="/portal/rich-menu" color="inherit" size="small">{t('rmg.auto')}</Button>}
      >
        {t('rmg.tip')}
      </Alert>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={700}>Recommended Rich Menu Layout</Typography>
              <List dense>
                <ListItem sx={{ px: 0 }}>
                  <ListItemText
                    primary={t('rmg.b1')}
                    secondary={t('rmg.link', undefined, { value: `${appUrl}/liff/{shopKey}` })}
                  />
                </ListItem>
                <ListItem sx={{ px: 0 }}>
                  <ListItemText
                    primary={t('rmg.b2')}
                    secondary={t('rmg.link', undefined, { value: `${appUrl}/liff/{shopKey}/member` })}
                  />
                </ListItem>
                <ListItem sx={{ px: 0 }}>
                  <ListItemText
                    primary={t('rmg.b3')}
                    secondary={t('rmg.b3_link')}
                  />
                </ListItem>
                <ListItem sx={{ px: 0 }}>
                  <ListItemText
                    primary={t('rmg.b4')}
                    secondary={t('rmg.b4_action')}
                  />
                </ListItem>
              </List>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 5 }}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={700}>{t('rmg.checklist')}</Typography>
              <List dense>
                <ListItem sx={{ px: 0 }}><ListItemText primary={t('rmg.c1')} /></ListItem>
                <ListItem sx={{ px: 0 }}><ListItemText primary={t('rmg.c2')} /></ListItem>
                <ListItem sx={{ px: 0 }}><ListItemText primary={t('rmg.c3')} /></ListItem>
                <ListItem sx={{ px: 0 }}><ListItemText primary={t('rmg.c4')} /></ListItem>
              </List>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Card>
        <CardContent>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} justifyContent="space-between" alignItems={{ xs: 'flex-start', md: 'center' }}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>{t('rmg.full')}</Typography>
              <Typography variant="body2" color="text.secondary">{t('rmg.full_help')}</Typography>
            </Box>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button component={Link} href="/blog" variant="outlined" startIcon={<MenuBookRoundedIcon />}>
                {t('rmg.open_posts')}
              </Button>
              <Button component={Link} href="/docs/line-setup-guide.pdf" target="_blank" variant="contained" startIcon={<OpenInNewRoundedIcon />}>
                {t('rmg.open_pdf')}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <Button component={Link} href="/portal/onboarding/line-setup" variant="outlined">{t('rmg.back')}</Button>
        <Button component={Link} href="/portal/line-settings" variant="contained">{t('go_line_settings')}</Button>
      </Stack>
    </Stack>
  );
}

