'use client';

import { useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import { CancelPolicyCard } from '@/components/portal/cancel-policy-card';
import { CustomerCreditDialog } from '@/components/customers/customer-credit-dialog';
import { useCancelRefundChoice } from '@/components/bookings/cancel-refund-dialog';

/** Sample queue and customer shown in the dialogs (fictional). */
const SAMPLE_QUEUE = 'A012';
const SAMPLE_CUSTOMER = { id: 'sample-customer', name: 'มะลิ ใจดี' };

/**
 * Renders one real portal component:
 * `card` (settings card), `cancel` (staff cancel dialog), `credit` (customer credit dialog).
 *
 * @param props.view - Which component to show.
 */
export function CancelPolicyPreview({ view }: { view: string }) {
  const { ask, dialog } = useCancelRefundChoice();
  const asked = useRef(false);

  useEffect(() => {
    if (view !== 'cancel' || asked.current) return;
    asked.current = true;
    void ask('sample-booking', SAMPLE_QUEUE);
  }, [view, ask]);

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', p: 3 }}>
      {view === 'card' ? (
        <Box id="preview-card" sx={{ maxWidth: 760 }}>
          <CancelPolicyCard />
        </Box>
      ) : null}
      {view === 'cancel' ? dialog : null}
      {view === 'credit' ? <CustomerCreditDialog customer={SAMPLE_CUSTOMER} onClose={() => undefined} /> : null}
    </Box>
  );
}
