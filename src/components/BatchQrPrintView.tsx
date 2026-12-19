import { useEffect, useState } from 'react';
import { AlertCircle, Printer, X } from 'lucide-react';
import type { BatchQrCodesResult } from '../types/gradebook';
import { generateQrSvgDataUrl } from '../utils/qrRenderer';

interface BatchQrPrintViewProps {
  isOpen: boolean;
  loading: boolean;
  result: BatchQrCodesResult | null;
  errorMessage: string | null;
  onClose: () => void;
}

export function BatchQrPrintView({
  isOpen,
  loading,
  result,
  errorMessage,
  onClose,
}: BatchQrPrintViewProps) {
  const [svgMap, setSvgMap] = useState<Record<string, string>>({});
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('printing-qr-sheet');
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.classList.remove('printing-qr-sheet');
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setSvgMap({});
    }
  }, [isOpen]);

  useEffect(() => {
    let cancelled = false;
    const items = result?.items ?? [];
    if (!isOpen || !result?.parentAppUrl || items.length === 0) {
      setSvgMap({});
      setRendering(false);
      return;
    }

    setRendering(true);
    void Promise.all(
      items.map(async (item) => {
        if (!item.qrUrl) return [item.studentId, ''] as const;
        const dataUrl = await generateQrSvgDataUrl(item.qrUrl, {
          width: 240,
          margin: 4,
          errorCorrectionLevel: 'M',
        });
        return [item.studentId, dataUrl] as const;
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        const next: Record<string, string> = {};
        for (const [id, dataUrl] of entries) {
          if (dataUrl) next[id] = dataUrl;
        }
        setSvgMap(next);
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, result]);

  if (!isOpen) return null;

  const missingUrl = Boolean(result && !result.parentAppUrl);
  const printableItems = result?.items.filter((item) => Boolean(item.qrUrl)) ?? [];

  return (
    <div
      className="qr-print-root fixed inset-0 z-[70] bg-[var(--bg-page)] overflow-y-auto flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-qr-print-title"
    >
      {/* Non-printing Toolbar */}
      <div className="print:hidden sticky top-0 z-10 bg-[var(--bg-card)] border-b border-[var(--border-default)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="batch-qr-print-title"
              className="text-sm sm:text-base font-semibold text-[var(--text-primary)] truncate"
            >
              批量打印全班二维码
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading || rendering || missingUrl || printableItems.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs sm:text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              打印 / 导出 PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭批量打印预览"
              className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-lg transition-colors whitespace-nowrap"
            >
              <X className="w-4 h-4" />
              关闭
            </button>
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 print:p-0 print:max-w-none space-y-5">
        {loading ? (
          <div className="py-24 text-center text-sm text-[var(--text-muted)]">
            正在准备全班二维码...
          </div>
        ) : errorMessage && !result ? (
          <div
            role="alert"
            className="rounded-xl border px-4 py-3 text-sm"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
          >
            {errorMessage}
          </div>
        ) : result ? (
          <>
            {missingUrl && (
              <div
                role="alert"
                className="print:hidden rounded-xl border px-4 py-3 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  borderColor: 'var(--danger-border)',
                  color: 'var(--danger-text)',
                }}
              >
                尚未配置 PARENT_APP_URL 环境变量，请在部署环境中设置家长端网址。
              </div>
            )}

            {result.decryptFailedStudents.length > 0 && (
              <div
                role="alert"
                className="print:hidden rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 leading-relaxed"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  borderColor: 'var(--danger-border)',
                  color: 'var(--danger-text)',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  以下学生历史二维码无法解密（可能已修改登录密码），未纳入打印页，请返回学生名单点击「重置凭据」后再打印：
                  {result.decryptFailedStudents.map((s) => s.name).join('、')}
                </span>
              </div>
            )}

            {!missingUrl && printableItems.length > 0 && (
              <div className="bg-white rounded-xl border border-[var(--border-default)] p-5 sm:p-8 print:border-0 print:rounded-none print:p-0 print:shadow-none">
                <div className="grid grid-cols-2 sm:grid-cols-3 print:grid-cols-3 gap-4 print:gap-3">
                  {printableItems.map((item) => (
                    <div
                      key={item.studentId}
                      className="qr-print-card border border-dashed border-[#A1A1AA] rounded-lg bg-white p-4 print:p-3 flex flex-col items-center justify-center text-center"
                    >
                      <div className="w-36 h-36 sm:w-40 sm:h-40 print:w-[44mm] print:h-[44mm] bg-white flex items-center justify-center">
                        {svgMap[item.studentId] ? (
                          <img
                            src={svgMap[item.studentId]}
                            alt={`${item.name} 的家长端登录二维码`}
                            className="w-full h-full object-contain block"
                          />
                        ) : (
                          <span className="text-[11px] text-[#71717A]">生成中...</span>
                        )}
                      </div>
                      <div className="mt-2 text-base font-bold text-[#18181B] leading-tight truncate max-w-full">
                        {item.name}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!missingUrl && printableItems.length === 0 && (
              <div className="py-20 text-center text-sm text-[var(--text-muted)]">
                暂无可打印的学生二维码
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
