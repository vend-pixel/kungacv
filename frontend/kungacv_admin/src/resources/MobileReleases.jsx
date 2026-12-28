import {
  Button,
  Datagrid,
  DateField,
  FunctionField,
  List,
  SearchInput,
  Show,
  SimpleShowLayout,
  TextField,
  useNotify,
} from "react-admin";
import { MobileListGuard, MobileShowGuard, TruncationNotice } from "./MobileShared";

const filters = [<SearchInput key="search" source="search" alwaysOn />];

function CopySha({ value }) {
  const notify = useNotify();
  if (!value) return "—";
  const shortHash = `${value.slice(0, 12)}…${value.slice(-8)}`;
  return (
    <span>
      {shortHash}{" "}
      <Button label="Copy" onClick={async (event) => {
        event.stopPropagation();
        try {
          await navigator.clipboard.writeText(value);
          notify("APK SHA-256 copied", { type: "info" });
        } catch {
          notify("Could not access clipboard", { type: "warning" });
        }
      }} />
    </span>
  );
}

export const MobileReleaseList = () => (
  <List filters={filters} sort={{ field: "publishedAt", order: "DESC" }} queryOptions={{ retry: false }}>
    <MobileListGuard>
      <TruncationNotice />
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <TextField source="versionName" />
        <TextField source="versionCode" />
        <TextField source="channel" />
        <TextField source="withdrawn" />
        <DateField source="publishedAt" showTime />
        <TextField source="size" />
        <FunctionField label="APK SHA-256" render={(record) => <CopySha value={record.apkSha256} />} />
      </Datagrid>
    </MobileListGuard>
  </List>
);

export const MobileReleaseShow = () => (
  <Show queryOptions={{ retry: false }}>
    <MobileShowGuard>
      <SimpleShowLayout>
        <TextField source="versionName" />
        <TextField source="versionCode" />
        <TextField source="channel" />
        <TextField source="withdrawn" />
        <DateField source="publishedAt" showTime />
        <TextField source="size" />
        <FunctionField label="APK SHA-256" render={(record) => <CopySha value={record.apkSha256} />} />
        <TextField source="downloadUrl" />
        <TextField source="releaseNotes" multiline />
      </SimpleShowLayout>
    </MobileShowGuard>
  </Show>
);
