import { useState } from "react";
import {
  BooleanField,
  Button,
  Datagrid,
  DateField,
  EmailField,
  FunctionField,
  List,
  SearchInput,
  Show,
  SimpleShowLayout,
  TextField,
  TopToolbar,
  useDataProvider,
  useNotify,
  useRecordContext,
  useRefresh,
} from "react-admin";
import { Alert, Dialog, DialogActions, DialogContent, DialogTitle, Button as MuiButton, Typography } from "@mui/material";
import { MobileListGuard, MobileShowGuard, TruncationNotice } from "./MobileShared";

const filters = [<SearchInput key="search" source="search" alwaysOn />];

function DeleteMobileUserButton() {
  const record = useRecordContext();
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!record) return null;

  const remove = async () => {
    setSaving(true);
    try {
      await dataProvider.deleteMobileUser(record.uid || record.id, true);
      notify("Mobile user and associated mobile data deleted; action recorded in audit logs.", { type: "info" });
      setOpen(false);
      refresh();
    } catch (error) {
      notify(error.message || "Mobile user deletion failed", { type: "warning" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button label="Delete" onClick={(event) => { event.stopPropagation(); setOpen(true); }} />
      <Dialog open={open} onClose={() => !saving && setOpen(false)}>
        <DialogTitle>Delete mobile user?</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>This permanently deletes the user and their mobile data. The action is recorded in admin audit logs.</Alert>
          <Typography>UID: {record.uid || record.id}</Typography>
        </DialogContent>
        <DialogActions>
          <MuiButton onClick={() => setOpen(false)} disabled={saving}>Cancel</MuiButton>
          <MuiButton color="error" variant="contained" onClick={remove} disabled={saving}>Delete permanently</MuiButton>
        </DialogActions>
      </Dialog>
    </>
  );
}

function UserDetailActions() {
  return <TopToolbar><DeleteMobileUserButton /></TopToolbar>;
}

export const MobileUserList = () => (
  <List filters={filters} sort={{ field: "createdAt", order: "DESC" }} queryOptions={{ retry: false }}>
    <MobileListGuard>
      <TruncationNotice />
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <TextField source="uid" label="UID" />
        <TextField source="displayName" />
        <EmailField source="email" />
        <BooleanField source="disabled" />
        <DateField source="createdAt" showTime />
        <DeleteMobileUserButton />
      </Datagrid>
    </MobileListGuard>
  </List>
);

export const MobileUserShow = () => (
  <Show actions={<UserDetailActions />} queryOptions={{ retry: false }}>
    <MobileShowGuard>
      <SimpleShowLayout>
        <TextField source="uid" label="UID" />
        <TextField source="displayName" />
        <EmailField source="email" />
        <TextField source="phoneNumber" />
        <BooleanField source="disabled" />
        <DateField source="createdAt" showTime />
        <DateField source="lastUpdated" showTime />
        <FunctionField label="Document count" render={(record) => record.counts?.documents ?? "—"} />
        <FunctionField label="Application count" render={(record) => record.counts?.applications ?? "—"} />
        <FunctionField label="Profile present" render={(record) => record.profilePresent ? "Yes" : "No"} />
        <FunctionField label="Settings present" render={(record) => record.settingsPresent ? "Yes" : "No"} />
        <FunctionField label="Recent documents" render={(record) => JSON.stringify(record.recentDocuments || [])} />
        <FunctionField label="Recent applications" render={(record) => JSON.stringify(record.recentApplications || [])} />
      </SimpleShowLayout>
    </MobileShowGuard>
  </Show>
);
