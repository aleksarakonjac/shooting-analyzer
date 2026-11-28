import { ForgotPasswordForm } from '@/components/ForgotPasswordForm';
import { Wordmark } from '@/components/Wordmark';
import { sr } from '@/lib/i18n/sr';

export default function ForgotPasswordPage() {
  return (
    <main className="auth">
      <div className="auth__brand"><Wordmark /></div>
      <section className="auth__card" aria-labelledby="forgot-title">
        <h1 id="forgot-title" className="auth__title">{sr.auth.forgotTitle}</h1>
        <ForgotPasswordForm />
      </section>
    </main>
  );
}
