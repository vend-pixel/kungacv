import { Alert, Box, Typography } from "@mui/material";
import { useListContext, useShowContext } from "react-admin";
import { isMobileNotConfiguredError } from "../dataProvider";

export const isMobileUnavailableError = (error) => error?.mobile === true && error.status >= 500;

export function MobileNotConfigured({ error, configured }) {
  const notConfigured = configured === false || isMobileNotConfiguredError(error);
  return (
    <Box sx={{ p: 3, maxWidth: 840 }}>
      <Alert severity={notConfigured ? "info" : "warning"}>
        <Typography variant="h6" component="div">
          {notConfigured ? "Mobile data not connected" : "Mobile data temporarily unavailable"}
        </Typography>
        <Typography sx={{ mt: 1 }}>
          {notConfigured
            ? "The web admin dashboard remains available. Configure Firebase Admin credentials on the backend to enable mobile data."
            : "Firebase is configured, but the backend could not reach Firestore. Check the backend service status and Firebase permissions, then retry."}
        </Typography>
        {notConfigured && (
          <Box component="ul" sx={{ mb: 0, mt: 1 }}>
            <li>Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY, or</li>
            <li>Set FIREBASE_SERVICE_ACCOUNT_JSON in the backend secret environment, or</li>
            <li>Set FIREBASE_CREDENTIALS_PATH or GOOGLE_APPLICATION_CREDENTIALS to a mounted service-account file.</li>
          </Box>
        )}
        {error?.message && !notConfigured && <Typography sx={{ mt: 1 }}>{error.message}</Typography>}
        <Typography variant="body2" sx={{ mt: 1 }}>
          Credentials belong in the backend environment or a mounted secret file; never enter them here.
        </Typography>
      </Alert>
    </Box>
  );
}

function ErrorGuard({ error, children }) {
  if (error) {
    if (isMobileNotConfiguredError(error) || isMobileUnavailableError(error)) {
      return <MobileNotConfigured error={error} />;
    }
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error">{error.message || "Unable to load mobile data."}</Alert>
      </Box>
    );
  }
  return children;
}

export function MobileListGuard({ children }) {
  const { error } = useListContext();
  return <ErrorGuard error={error}>{children}</ErrorGuard>;
}

export function MobileShowGuard({ children }) {
  const { error } = useShowContext();
  return <ErrorGuard error={error}>{children}</ErrorGuard>;
}

export function TruncationNotice() {
  const { data } = useListContext();
  const records = Array.isArray(data) ? data : Object.values(data || {});
  if (!records.some((record) => record.__truncatedScan)) return null;
  return <Alert severity="warning" sx={{ m: 2 }}>This result set was scanned with a 5,000-record cap. Some older records may not appear.</Alert>;
}
