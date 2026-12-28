import {
  Datagrid,
  DateField,
  List,
  SearchInput,
  TextInput,
  FunctionField,
  Show,
  SimpleShowLayout,
  TextField,
} from "react-admin";
import { MobileListGuard, MobileShowGuard, TruncationNotice } from "./MobileShared";

const filters = [
  <SearchInput key="search" source="search" alwaysOn />,
  <TextInput key="type" source="type" />,
  <TextInput key="status" source="status" />,
];

export const MobileDocumentList = () => (
  <List filters={filters} sort={{ field: "updatedAt", order: "DESC" }} queryOptions={{ retry: false }}>
    <MobileListGuard>
      <TruncationNotice />
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <TextField source="title" />
        <TextField source="type" />
        <TextField source="status" />
        <TextField source="userId" label="User UID" />
        <DateField source="updatedAt" showTime />
      </Datagrid>
    </MobileListGuard>
  </List>
);

export const MobileDocumentShow = () => (
  <Show queryOptions={{ retry: false }}>
    <MobileShowGuard>
      <SimpleShowLayout>
        <TextField source="documentId" label="Document ID" />
        <TextField source="userId" label="User UID" />
        <TextField source="title" />
        <TextField source="type" />
        <TextField source="status" />
        <DateField source="createdAt" showTime />
        <DateField source="updatedAt" showTime />
        <TextField source="summary" />
        <FunctionField label="Sanitized content preview" render={(record) => typeof record.content === "string" ? record.content : JSON.stringify(record.content || {}, null, 2)} />
      </SimpleShowLayout>
    </MobileShowGuard>
  </Show>
);
