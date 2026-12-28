import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, FormControlLabel, Stack, Switch, TextField, Typography } from "@mui/material";
import { useDataProvider, useNotify } from "react-admin";
import { isMobileUnavailableError, MobileNotConfigured } from "./MobileShared";

const emptyConfig = {
  minSupportedVersionCode: 0,
  recommendedVersionCode: 0,
  directUpdaterEnabled: false,
  bugReportingEnabled: true,
  announcementTitle: "",
  announcementBody: "",
  supportEmail: "",
};

export const MobileConfigPage = () => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const [config, setConfig] = useState(emptyConfig);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await dataProvider.getOne("mobile-config", { id: "public" });
      setConfig({ ...emptyConfig, ...result.data });
    } catch (loadError) {
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, [dataProvider]);

  useEffect(() => { loadConfig(); }, [loadConfig]);

  const setField = (field) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setConfig((current) => ({ ...current, [field]: value }));
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const supportEmail = String(config.supportEmail || "").trim();
    const payload = {
      minSupportedVersionCode: Number(config.minSupportedVersionCode),
      recommendedVersionCode: Number(config.recommendedVersionCode),
      directUpdaterEnabled: Boolean(config.directUpdaterEnabled),
      bugReportingEnabled: Boolean(config.bugReportingEnabled),
      announcementTitle: config.announcementTitle,
      announcementBody: config.announcementBody,
      // The backend validates supportEmail with @IsEmail(); send null to clear it.
      supportEmail: supportEmail || null,
    };
    try {
      const result = await dataProvider.updatePlatformConfig(payload);
      setConfig({ ...emptyConfig, ...result.data });
      notify("Mobile platform configuration saved and audit logged", { type: "info" });
    } catch (saveError) {
      setError(saveError);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Box sx={{ p: 4, display: "flex", justifyContent: "center" }}><CircularProgress /></Box>;
  if (isMobileUnavailableError(error)) return <MobileNotConfigured error={error} />;

  return (
    <Box component="form" onSubmit={save} sx={{ p: 3, maxWidth: 760 }}>
      <Typography variant="h5" gutterBottom>Mobile platform configuration</Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Only allowlisted public configuration fields can be changed. Saves are recorded in the mobile admin audit log.
      </Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error.message || "Configuration could not be saved."}</Alert>}
      <Stack spacing={2}>
        <TextField label="Minimum supported version code" type="number" value={config.minSupportedVersionCode ?? 0} onChange={setField("minSupportedVersionCode")} inputProps={{ min: 0 }} />
        <TextField label="Recommended version code" type="number" value={config.recommendedVersionCode ?? 0} onChange={setField("recommendedVersionCode")} inputProps={{ min: 0 }} />
        <FormControlLabel control={<Switch checked={Boolean(config.directUpdaterEnabled)} onChange={setField("directUpdaterEnabled")} />} label="Direct updater enabled" />
        <FormControlLabel control={<Switch checked={Boolean(config.bugReportingEnabled)} onChange={setField("bugReportingEnabled")} />} label="Bug reporting enabled" />
        <TextField label="Announcement title" value={config.announcementTitle || ""} onChange={setField("announcementTitle")} inputProps={{ maxLength: 200 }} />
        <TextField label="Announcement body" value={config.announcementBody || ""} onChange={setField("announcementBody")} multiline minRows={4} inputProps={{ maxLength: 2000 }} />
        <TextField label="Support email" type="email" value={config.supportEmail || ""} onChange={setField("supportEmail")} />
        <Box><Button type="submit" variant="contained" disabled={saving}>{saving ? "Saving…" : "Save configuration"}</Button></Box>
      </Stack>
    </Box>
  );
};
