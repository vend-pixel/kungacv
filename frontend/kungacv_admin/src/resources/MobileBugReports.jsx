import { useState } from "react";
import {
  Button,
  Datagrid,
  DateField,
  TextInput,
  FunctionField,
  List,
  SearchInput,
  SelectInput,
  Show,
  SimpleShowLayout,
  TextField,
  TopToolbar,
  useDataProvider,
  useNotify,
  useRecordContext,
  useRefresh,
} from "react-admin";
import { MobileListGuard, MobileShowGuard, TruncationNotice } from "./MobileShared";

const statusChoices = [
  { id: "submitted", name: "Submitted" },
  { id: "triaged", name: "Triaged" },
  { id: "resolved", name: "Resolved" },
];
const filters = [
  <SearchInput key="search" source="search" alwaysOn />,
  <SelectInput key="status" source="status" choices={statusChoices} />,
  <TextInput key="category" source="category" />,
  <TextInput key="version" source="version" />,
];

function StatusActions() {
  const record = useRecordContext();
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const refresh = useRefresh();
  const [pending, setPending] = useState(false);
  if (!record) return null;

  const nextStatus = record.status === "submitted" ? "triaged" : record.status === "triaged" ? "resolved" : null;
  const nextChoice = statusChoices.find(({ id }) => id === nextStatus);

  return (
    <span>
      {nextChoice && [nextChoice].map(({ id, name }) => (
        <Button key={id} label={`Mark ${name}`} disabled={pending} onClick={async (event) => {
          event.stopPropagation();
          setPending(true);
          try {
            await dataProvider.updateBugReportStatus(record.id, id);
            notify(`Bug report marked ${name.toLowerCase()}`, { type: "info" });
            refresh();
          } catch (error) {
            notify(error.message || "Status update failed", { type: "warning" });
          } finally {
            setPending(false);
          }
        }} />
      ))}
    </span>
  );
}

const BugReportActions = () => <TopToolbar><StatusActions /></TopToolbar>;

export const MobileBugReportList = () => (
  <List filters={filters} sort={{ field: "createdAt", order: "DESC" }} queryOptions={{ retry: false }}>
    <MobileListGuard>
      <TruncationNotice />
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <TextField source="title" />
        <TextField source="category" />
        <TextField source="version" />
        <TextField source="status" />
        <DateField source="createdAt" showTime />
        <StatusActions />
      </Datagrid>
    </MobileListGuard>
  </List>
);

export const MobileBugReportShow = () => (
  <Show actions={<BugReportActions />} queryOptions={{ retry: false }}>
    <MobileShowGuard>
      <SimpleShowLayout>
        <TextField source="title" />
        <TextField source="category" />
        <TextField source="version" />
        <TextField source="status" />
        <TextField source="description" multiline />
        <DateField source="createdAt" showTime />
        <DateField source="updatedAt" showTime />
        <FunctionField label="Diagnostics" render={(record) => JSON.stringify(record.diagnostics || {}, null, 2)} />
        <FunctionField label="Attachments" render={(record) => record.attachments ? "Attachment metadata present (payload omitted)" : "None"} />
        <StatusActions />
      </SimpleShowLayout>
    </MobileShowGuard>
  </Show>
);
