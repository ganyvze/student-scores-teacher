import { useEffect, useState } from 'react';
import { AlertCircle, Download, QrCode, RotateCcw, X } from 'lucide-react';
import type { StudentQrCodeResult } from '../types/gradebook';
import {
  buildQrPngFilename,
  downloadDataUrl,
  generateQrCardPngDataUrl,
  generateQrSvgDataUrl,
} from '../utils/qrRenderer';

interface QrCodeModalProps {
  isOpen: boolean;
  loading: boolean;
  result: StudentQrCodeResult | null;
  errorMessage: string | null;
  onClose: () => void;
  onResetCredentials: (studentId: string) => void;
}

export function QrCodeModal({
  isOpen,
  loading,
  result,
  errorMessage,
  onClose,
  onResetCredentials,
}: QrCodeModalProps) {
  const [svgDataUrl, setSvgDataUrl] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setSvgDataUrl(null);
      setRenderError(null);
    }
  }, [isOpen]);

  useEffect(() => {
    let cancelled = false;
    const qrUrl = result?.ok && result?.qrUrl ? result.qrUrl : '';
    if (!isOpen || !qrUrl) {
      setSvgDataUrl(null);
      setRenderError(null);
      return;
    }

    setRenderError(null);
    void generateQrSvgDataUrl(qrUrl, {
      width: 280,
      margin: 4,
      errorCorrectionLevel: 'H',
    })
      .then((dataUrl) => {
        if (!cancelled) setSvgDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setRenderError('二维码生成失败，请重试');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, result?.ok, result?.qrUrl]);

  if (!isOpen) return null;

  const missingUrl = Boolean(result && result.ok && !result.decryptFailed && !result.parentAppUrl);

  async function handleDownloadPng() {
    if (!result?.qrUrl) return;
    setDownloading(true);
    setRenderError(null);
    try {
      const pngUrl = await generateQrCardPngDataUrl(result.qrUrl, result.name, {
        margin: 4,
        errorCorrectionLevel: 'H',
      });
      downloadDataUrl(pngUrl, buildQrPngFilename(result.name));
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : '导出 PNG 失败，请重试');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--bg-overlay)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl flex flex-col shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h3
              id="qr-modal-title"
              className="text-base font-semibold text-[var(--text-primary)] truncate"
            >
              家长端二维码
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭二维码窗口"
            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {loading ? (
            <div className="py-16 text-center text-sm text-[var(--text-muted)]">
              正在生成二维码...
            </div>
          ) : errorMessage && !result ? (
            <div
              role="alert"
              className="rounded-lg border px-4 py-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--danger-bg)',
                borderColor: 'var(--danger-border)',
                color: 'var(--danger-text)',
              }}
            >
              {errorMessage}
            </div>
          ) : result?.decryptFailed ? (
            <div className="space-y-4 text-center">
              <div
                role="alert"
                className="rounded-lg border px-4 py-3.5 text-xs leading-relaxed text-left flex items-start gap-2.5"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  borderColor: 'var(--danger-border)',
                  color: 'var(--danger-text)',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {result.error ||
                    '历史二维码凭据无法解密（可能已修改登录密码），请点击「重置凭据」生成新二维码。'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onResetCredentials(result.studentId)}
                className="inline-flex items-center justify-center gap-1.5 w-full h-10 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                重置凭据（访问码 + 二维码）
              </button>
            </div>
          ) : result ? (
            <>
              {missingUrl ? (
                <div
                  role="alert"
                  className="rounded-lg border px-4 py-3 text-xs leading-relaxed"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    borderColor: 'var(--danger-border)',
                    color: 'var(--danger-text)',
                  }}
                >
                  尚未配置 PARENT_APP_URL 环境变量，请在部署环境中设置家长端网址。
                </div>
              ) : result.qrUrl ? (
                <>
                  <div className="mx-auto max-w-[260px] bg-white rounded-xl border border-[#E4E4E7] p-4 text-center shadow-xs">
                    <div className="w-[216px] h-[216px] mx-auto bg-white flex items-center justify-center">
                      {svgDataUrl ? (
                        <img
                          src={svgDataUrl}
                          alt={`${result.name} 的家长端登录二维码`}
                          className="w-full h-full object-contain block"
                        />
                      ) : (
                        <span className="text-xs text-[#71717A]">渲染中...</span>
                      )}
                    </div>
                    <div className="mt-2.5 text-lg font-bold text-[#18181B] tracking-tight truncate">
                      {result.name}
                    </div>
                  </div>

                  {renderError && (
                    <p
                      className="text-xs text-center"
                      role="alert"
                      style={{ color: 'var(--danger-text)' }}
                    >
                      {renderError}
                    </p>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={downloading}
                      onClick={() => void handleDownloadPng()}
                      className="inline-flex items-center justify-center gap-1.5 w-full h-10 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 rounded-lg transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      {downloading ? '导出中...' : '下载二维码图片'}
                    </button>
                  </div>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
