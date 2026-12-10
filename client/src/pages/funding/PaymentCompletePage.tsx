import { Helmet } from 'react-helmet-async';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import { Card } from '@/components/ui/Card';

/**
 * Where the payment gateway returns after a checkout started in the mobile
 * app. It runs in the app's browser tab, which has no SubPlug session, so it
 * only tells the customer to go back; the app checks and credits the payment.
 */
export function PaymentCompletePage() {
  const [searchParams] = useSearchParams();
  const reference = searchParams.get('reference') ?? searchParams.get('trxref') ?? searchParams.get('tx_ref');

  return (
    <div className="grid min-h-dvh place-items-center bg-surface px-4">
      <Helmet>
        <title>Payment complete — SubPlug</title>
        <meta name="robots" content="noindex,nofollow" />
      </Helmet>
      <Card className="w-full max-w-sm p-8 text-center">
        <BrandMark variant="full" className="mx-auto [&_img]:h-10" />
        <span className="mx-auto mt-6 grid h-14 w-14 place-items-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-ink">Return to the SubPlug app</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Close this page to go back. The app confirms your payment and credits your wallet as soon as the payment
          gateway verifies it.
        </p>
        {reference ? <p className="mt-4 font-mono text-[11px] text-subtle">Reference {reference}</p> : null}
      </Card>
    </div>
  );
}
