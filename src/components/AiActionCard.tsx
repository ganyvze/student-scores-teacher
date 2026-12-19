import { Check, Loader2 } from 'lucide-react';
import type { AiProposalStatus } from '../types/gradebook';

interface AiActionCardProps {
  actionCount: number;
  status: AiProposalStatus;
  applying?: boolean;
  onViewDetails: () => void;
  onWithdraw: () => void;
  onApprove: () => void;
}

export function AiActionCard({
  actionCount,
  status,
  applying = false,
  onViewDetails,
  onWithdraw,
  onApprove,
}: AiActionCardProps) {
  return (
    <div
      className={`mt-3 flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-colors ${
        status === 'withdrawn'
          ? 'bg-[var(--bg-page)] border-[var(--border-subtle)] opacity-75'
          : 'bg-[var(--bg-subtle)] border-[var(--border-default)] hover:border-[var(--border-hover)]'
      }`}
    >
      <button
        type="button"
        onClick={onViewDetails}
        className="flex-1 min-w-0 text-left group focus:outline-none"
      >
        <div className="text-sm font-medium text-[var(--text-primary)] truncate group-hover:text-[var(--accent-text)] transition-colors">
          已编辑 {actionCount} 条数据
        </div>
        <div className="text-xs text-[var(--text-muted)] mt-0.5">
          {status === 'applied'
            ? '已写入成绩表，点击查看详情'
            : status === 'withdrawn'
              ? '已撤回本次提案'
              : '点击查看详情'}
        </div>
      </button>

      {status === 'pending' ? (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={applying}
            onClick={onWithdraw}
            className="h-8 px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] disabled:opacity-50 border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap"
          >
            撤回
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={onApprove}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {applying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            同意
          </button>
        </div>
      ) : status === 'applied' ? (
        <span
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium shrink-0"
          style={{
            backgroundColor: 'var(--delta-up-bg)',
            color: 'var(--delta-up-text)',
          }}
        >
          <Check className="w-3.5 h-3.5" />
          已同意
        </span>
      ) : (
        <span className="inline-flex items-center h-7 px-2.5 rounded-lg text-xs font-medium text-[var(--text-muted)] bg-[var(--bg-subtle)] shrink-0">
          已撤回
        </span>
      )}
    </div>
  );
}
