import FullscreenIcon from '@mui/icons-material/Fullscreen';
import RefreshIcon from '@mui/icons-material/Refresh';
import SaveIcon from '@mui/icons-material/Save';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, fetchEinkSettings, fetchEinkSvg, updateEinkSettings, type EinkSettings } from '../api.js';
import { formatErrorMessage } from '../utils/format.js';

export interface EinkDisplayViewProps {
  onNotify: (severity: 'success' | 'error' | 'info', message: string) => void;
}

interface DashboardImage {
  svg: string;
  url: string;
}

function toBlobUrl(svg: string): string {
  return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
}

/**
 * 電子紙看板：直接在裝置上把綜合預報渲染為高對比 SVG。
 * - 一般模式：預覽與調整設定
 * - 全螢幕看板模式：點螢幕任一處重新整理、點右上角或按返回鍵離開；
 *   只有內容真的改變才更新畫面，避免電子紙無謂地整頁閃爍。
 */
export function EinkDisplayView({ onNotify }: EinkDisplayViewProps) {
  const [settings, setSettings] = useState<EinkSettings | null>(null);
  const [saved, setSaved] = useState<EinkSettings | null>(null);
  const [image, setImage] = useState<DashboardImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [kiosk, setKiosk] = useState(false);
  const imageRef = useRef<DashboardImage | null>(null);
  const settingsRef = useRef<EinkSettings | null>(null);
  settingsRef.current = settings;

  const render = useCallback(async (refresh: boolean) => {
    const current = settingsRef.current;
    if (!current) return;
    setLoading(true);
    try {
      const svg = await fetchEinkSvg({
        orientation: current.orientation,
        hours: current.hours,
        refresh,
      });
      setError(null);
      if (imageRef.current?.svg === svg) {
        return; // 內容沒變：不更換圖片，避免電子紙重繪
      }
      const next = { svg, url: toBlobUrl(svg) };
      const previous = imageRef.current;
      imageRef.current = next;
      setImage(next);
      if (previous) URL.revokeObjectURL(previous.url);
    } catch (err) {
      setError(
        err instanceof ApiClientError && err.code === 'NO_DEFAULT_LOCATION'
          ? '尚未設定預設地區，請先到「預設地區」新增縣市或鄉鎮。'
          : formatErrorMessage(err),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEinkSettings()
      .then((data) => {
        setSettings(data);
        setSaved(data);
        settingsRef.current = data;
        void render(false);
      })
      .catch((err: unknown) => onNotify('error', `讀取顯示設定失敗：${formatErrorMessage(err)}`));
    return () => {
      if (imageRef.current) URL.revokeObjectURL(imageRef.current.url);
    };
  }, [onNotify, render]);

  // 自動更新（以快取為主，只有各來源更新頻率到期才會真的對外抓取）
  useEffect(() => {
    const minutes = settings?.autoRefreshMinutes ?? 0;
    if (minutes <= 0) return undefined;
    const timer = setInterval(() => void render(false), minutes * 60_000);
    return () => clearInterval(timer);
  }, [settings?.autoRefreshMinutes, render]);

  // 看板模式：返回鍵離開、嘗試保持喚醒
  useEffect(() => {
    if (!kiosk) return undefined;
    window.history.pushState({ einkKiosk: true }, '');
    const onPop = (): void => setKiosk(false);
    window.addEventListener('popstate', onPop);

    let wakeLock: { release: () => Promise<void> } | null = null;
    const requestWake = async (): Promise<void> => {
      if (!settingsRef.current?.keepAwake) return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
      } catch {
        wakeLock = null; // 裝置 WebView 不支援時靜默略過
      }
    };
    void requestWake();
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void requestWake();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', onVisible);
      void wakeLock?.release().catch(() => undefined);
    };
  }, [kiosk]);

  const exitKiosk = (): void => {
    if (window.history.state?.einkKiosk) {
      window.history.back(); // 觸發 popstate → setKiosk(false)
    } else {
      setKiosk(false);
    }
  };

  const dirty = settings !== null && saved !== null && JSON.stringify(settings) !== JSON.stringify(saved);

  const handleSave = async (): Promise<void> => {
    if (!settings) return;
    try {
      const next = await updateEinkSettings(settings);
      setSettings(next);
      setSaved(next);
      settingsRef.current = next;
      onNotify('success', '已儲存電子紙顯示設定');
      await render(false);
    } catch (err) {
      onNotify('error', `儲存失敗：${formatErrorMessage(err)}`);
    }
  };

  if (!settings) {
    return <Typography>讀取顯示設定中…</Typography>;
  }

  if (kiosk) {
    return (
      <Box
        onClick={() => void render(true)}
        sx={{ position: 'fixed', inset: 0, zIndex: 2000, bgcolor: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        {image ? (
          <img
            src={image.url}
            alt="電子紙天氣看板"
            style={{ maxWidth: '100vw', maxHeight: '100vh', width: '100%', height: '100%', objectFit: 'contain' }}
          />
        ) : (
          <Typography>{error ?? '載入中…'}</Typography>
        )}
        {/* 右上角熱區：點一下離開看板模式（不畫任何圖示，避免擋住畫面） */}
        <Box
          onClick={(event) => {
            event.stopPropagation();
            exitKiosk();
          }}
          aria-label="離開看板模式"
          role="button"
          sx={{ position: 'absolute', top: 0, right: 0, width: '14vw', height: '14vw', minWidth: 64, minHeight: 64 }}
        />
      </Box>
    );
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5">電子紙看板</Typography>
        <Typography color="text.secondary">
          在這台裝置上直接產生高對比黑白天氣看板。進入全螢幕後，點畫面重新整理、點右上角或按返回鍵離開。
        </Typography>
      </Box>

      {error && <Alert severity="warning">{error}</Alert>}

      <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
        <Button variant="contained" startIcon={<FullscreenIcon />} onClick={() => setKiosk(true)} disabled={!image}>
          全螢幕看板
        </Button>
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void render(true)} disabled={loading}>
          {loading ? '更新中…' : '立即重新取得預報'}
        </Button>
      </Stack>

      <Card>
        <CardContent>
          {image ? (
            <img
              src={image.url}
              alt="電子紙天氣看板預覽"
              style={{ width: '100%', maxWidth: settings.orientation === 'portrait' ? 420 : 760, display: 'block', margin: '0 auto', border: '2px solid #000' }}
            />
          ) : (
            <Typography color="text.secondary">{loading ? '產生看板中…' : '尚無看板內容'}</Typography>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Typography variant="h6">顯示設定</Typography>
            <TextField
              select
              label="螢幕方向"
              value={settings.orientation}
              onChange={(e) => setSettings({ ...settings, orientation: e.target.value as EinkSettings['orientation'] })}
            >
              <MenuItem value="landscape-right">橫式</MenuItem>
              <MenuItem value="portrait">直式</MenuItem>
            </TextField>
            <TextField
              label="預報涵蓋小時數"
              type="number"
              value={settings.hours}
              onChange={(e) => setSettings({ ...settings, hours: Number(e.target.value) })}
              slotProps={{ htmlInput: { min: 1, max: 168 } }}
            />
            <TextField
              label="自動更新間隔（分鐘，0 為不自動更新）"
              type="number"
              value={settings.autoRefreshMinutes}
              onChange={(e) => setSettings({ ...settings, autoRefreshMinutes: Number(e.target.value) })}
              helperText="只有內容真的改變才會重繪畫面；對外抓取仍依各氣象來源的更新頻率，不會多耗 API 額度。"
              slotProps={{ htmlInput: { min: 0, max: 1440 } }}
            />
            <FormControlLabel
              control={
                <Switch checked={settings.keepAwake} onChange={(e) => setSettings({ ...settings, keepAwake: e.target.checked })} />
              }
              label="看板模式嘗試保持螢幕不休眠（需裝置 WebView 支援；也可在系統設定調整休眠時間）"
            />
            <Box>
              <Button variant="contained" startIcon={<SaveIcon />} onClick={() => void handleSave()} disabled={!dirty}>
                儲存設定
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
