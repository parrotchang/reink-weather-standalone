import SaveIcon from '@mui/icons-material/Save';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControlLabel,
  Link,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchAppSettings,
  fetchForecast,
  fetchProviders,
  updateAppSettings,
  type AppProviderSettings,
} from '../api.js';
import { formatErrorMessage } from '../utils/format.js';

export interface SettingsViewProps {
  onNotify: (severity: 'success' | 'error' | 'info', message: string) => void;
  /** 儲存後通知上層重新載入來源狀態與預報 */
  onSaved: () => void;
}

const PRIMARY_OPTIONS = [
  { value: 'cwa', label: 'CWA 中央氣象署（台灣建議）' },
  { value: 'accuweather', label: 'AccuWeather' },
  { value: 'met-norway', label: 'MET Norway' },
  { value: 'open-meteo', label: 'Open-Meteo' },
  { value: 'none', label: '不指定主來源（純加權平均）' },
];

export function SettingsView({ onNotify, onSaved }: SettingsViewProps) {
  const [form, setForm] = useState<AppProviderSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAppSettings()
      .then((data) => {
        if (!cancelled) setForm(data);
      })
      .catch((error: unknown) => onNotify('error', `讀取設定失敗：${formatErrorMessage(error)}`));
    return () => {
      cancelled = true;
    };
  }, [onNotify]);

  if (!form) {
    return <Typography>讀取設定中…</Typography>;
  }

  const patch = (partial: Partial<AppProviderSettings>) => setForm({ ...form, ...partial });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setReport(null);
    try {
      const saved = await updateAppSettings(form);
      setForm(saved);
      onNotify('success', '設定已儲存，正在測試氣象來源…');

      // 儲存後立即實際抓取一次，讓使用者馬上知道金鑰有沒有填對
      let forecastError: string | null = null;
      try {
        await fetchForecast({ refresh: true });
      } catch (error) {
        forecastError = formatErrorMessage(error);
      }
      const providers = await fetchProviders();
      const lines = providers.map((provider) => {
        const state = !provider.enabled
          ? '已停用'
          : provider.lastError
            ? `失敗：${provider.lastError}`
            : provider.lastFetchedAt
              ? '正常'
              : '尚無資料';
        return `${provider.providerId}：${state}`;
      });
      if (forecastError) {
        lines.push(`綜合預報：${forecastError}`);
      }
      setReport(lines.join('\n'));
      onSaved();
    } catch (error) {
      onNotify('error', `儲存設定失敗：${formatErrorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box component="form" onSubmit={handleSubmit}>
      <Stack spacing={3}>
        <Box>
          <Typography variant="h5">設定</Typography>
          <Typography color="text.secondary">
            所有金鑰只儲存在這台裝置上，App 直接向各氣象服務查詢，沒有任何中介伺服器。
          </Typography>
        </Box>

        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">AccuWeather</Typography>
              <Typography variant="body2" color="text.secondary">
                到{' '}
                <Link href="https://developer.accuweather.com/" target="_blank" rel="noreferrer">
                  developer.accuweather.com
                </Link>{' '}
                註冊並建立 App 即可取得免費金鑰（每日約 50 次呼叫）。每次更新消耗 1–2 次額度，建議保持預設的 180 分鐘更新頻率。
              </Typography>
              <TextField
                label="AccuWeather API Key"
                type="password"
                value={form.accuweatherApiKey}
                onChange={(e) => patch({ accuweatherApiKey: e.target.value })}
                autoComplete="off"
                fullWidth
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={form.accuweatherIncludeDaily}
                    onChange={(e) => patch({ accuweatherIncludeDaily: e.target.checked })}
                  />
                }
                label="同時取得 5 日預報（涵蓋 12 小時之後的時段，每次更新多用 1 次額度）"
              />
            </Stack>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">MET Norway 挪威氣象局</Typography>
              <Typography variant="body2" color="text.secondary">
                免金鑰、預設啟用，全球任何經緯度皆可查詢。依{' '}
                <Link href="https://api.met.no/doc/TermsOfService" target="_blank" rel="noreferrer">
                  使用條款
                </Link>{' '}
                建議填入聯絡方式（Email 或網址），App 會把它附在請求的 User-Agent 中；留空也能使用。
              </Typography>
              <TextField
                label="聯絡方式（選填）"
                value={form.metNorwayContact}
                onChange={(e) => patch({ metNorwayContact: e.target.value })}
                autoComplete="off"
                fullWidth
              />
            </Stack>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">中央氣象署 CWA</Typography>
              <Typography variant="body2" color="text.secondary">
                到{' '}
                <Link href="https://opendata.cwa.gov.tw/" target="_blank" rel="noreferrer">
                  氣象資料開放平臺
                </Link>{' '}
                申請授權碼。不填則不使用 CWA。
              </Typography>
              <TextField
                label="CWA 授權碼"
                type="password"
                value={form.cwaApiKey}
                onChange={(e) => patch({ cwaApiKey: e.target.value })}
                autoComplete="off"
                fullWidth
              />
              <TextField
                select
                label="鄉鎮預報模式"
                value={form.cwaTownshipMode}
                onChange={(e) => patch({ cwaTownshipMode: e.target.value as AppProviderSettings['cwaTownshipMode'] })}
                fullWidth
              >
                <MenuItem value="3d">未來 3 天（逐 3 小時）</MenuItem>
                <MenuItem value="7d">未來 1 週（逐 12 小時）</MenuItem>
                <MenuItem value="3d+7d">3 天 + 1 週</MenuItem>
              </TextField>
            </Stack>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">Open-Meteo 與融合策略</Typography>
              <Typography variant="body2" color="text.secondary">
                Open-Meteo 不需要金鑰，預設啟用，可在沒有任何金鑰時單獨使用。
              </Typography>
              <TextField
                label="Open-Meteo 模型"
                value={form.openMeteoModel}
                onChange={(e) => patch({ openMeteoModel: e.target.value })}
                helperText="預設 best_match；也可填 ecmwf_ifs025、jma_seamless 等"
                fullWidth
              />
              <TextField
                select
                label="融合主來源（顯示數值以它為準，其他來源做交叉比對）"
                value={form.primaryProvider}
                onChange={(e) => patch({ primaryProvider: e.target.value })}
                fullWidth
              >
                {PRIMARY_OPTIONS.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </CardContent>
        </Card>

        <Box>
          <Button type="submit" variant="contained" size="large" startIcon={<SaveIcon />} disabled={saving}>
            {saving ? '儲存並測試中…' : '儲存並測試連線'}
          </Button>
        </Box>

        {report && (
          <Alert severity="info" sx={{ whiteSpace: 'pre-line' }}>
            {report}
          </Alert>
        )}
      </Stack>
    </Box>
  );
}
