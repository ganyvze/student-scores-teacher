import { useState, type FormEvent } from 'react';
import { ArrowRight, Lock } from 'lucide-react';

interface PasswordLoginViewProps {
  passwordConfigured: boolean;
  onLogin: (password: string) => Promise<void>;
}

export function PasswordLoginView({
  passwordConfigured,
  onLogin,
}: PasswordLoginViewProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password) {
      setError('请输入访问密码');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onLogin(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-7">
        <div className="flex items-center gap-2.5 mb-6">
          <div className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)]">
            <Lock className="w-4 h-4" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
            教师登录
          </h1>
        </div>

        {!passwordConfigured ? (
          <div
            role="alert"
            className="border rounded-lg p-3.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
          >
            尚未配置 <code className="font-mono-num font-semibold">ACCESS_PASSWORD</code> 环境变量。请在 Cloudflare Pages 设置中添加访问密码后重新部署。
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="access-password-input"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                访问密码
              </label>
              <input
                id="access-password-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                autoComplete="current-password"
                className="w-full h-10 px-3 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--text-faint)]"
              />
            </div>

            {error && (
              <p className="text-xs" role="alert" style={{ color: 'var(--danger-text)' }}>
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 inline-flex items-center justify-center gap-1.5 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? (
                '验证中...'
              ) : (
                <>
                  <span>进入</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
