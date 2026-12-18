import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';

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
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-[#E2E8F0] rounded-xl p-7">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-lg bg-[#F1F5F9] flex items-center justify-center text-[#0F172A]">
            <Lock className="w-4 h-4" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-[#0F172A]">
            简记成绩
          </h1>
        </div>

        <p className="text-xs text-[#64748B] mb-6 leading-relaxed">
          请输入访问密码以进入成绩录入与分析工作台
        </p>

        {!passwordConfigured ? (
          <div
            role="alert"
            className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg p-3.5 text-xs leading-relaxed"
          >
            尚未配置 <code className="font-mono-num font-semibold">ACCESS_PASSWORD</code> 环境变量。请在 Cloudflare Pages 设置中添加访问密码后重新部署。
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="access-password-input"
                className="block text-xs font-medium text-[#475569] mb-1.5"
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
                placeholder="请输入访问密码"
                className="w-full h-10 px-3 text-sm bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            {error && (
              <p className="text-xs text-[#DC2626]" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? '验证中...' : '进入工作台'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
