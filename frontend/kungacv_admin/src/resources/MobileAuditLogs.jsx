import {
  Datagrid,
  DateField,
  DateInput,
  FunctionField,
  List,
  TextField,
  TextInput,
} from "react-admin";
import { MobileListGuard, TruncationNotice } from "./MobileShared";

const filters = [
  <TextInput key="actorUid" source="actorUid" label="Actor UID" />,
  <TextInput key="action" source="action" />,
  <TextInput key="targetPath" source="targetPath" />,
  <DateInput key="from" source="from" label="From date" />,
  <DateInput key="to" source="to" label="To date" />,
];

export const MobileAuditLogList = () => (
  <List filters={filters} sort={{ field: "createdAt", order: "DESC" }} queryOptions={{ retry: false }}>
    <MobileListGuard>
      <TruncationNotice />
      <Datagrid bulkActionButtons={false}>
        <DateField source="createdAt" showTime />
        <TextField source="actorUid" />
        <TextField source="action" />
        <TextField source="targetPath" />
        <FunctionField label="Details" render={(record) => JSON.stringify(record.details || {}, null, 2)} />
      </Datagrid>
    </MobileListGuard>
  </List>
);
