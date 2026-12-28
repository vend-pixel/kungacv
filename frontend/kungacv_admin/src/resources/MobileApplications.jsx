import {
  Datagrid,
  DateField,
  List,
  SearchInput,
  TextInput,
  Show,
  SimpleShowLayout,
  TextField,
} from "react-admin";
import { MobileListGuard, MobileShowGuard, TruncationNotice } from "./MobileShared";

const filters = [
  <SearchInput key="search" source="search" alwaysOn />,
  <TextInput key="status" source="status" />,
];

export const MobileApplicationList = () => (
  <List filters={filters} sort={{ field: "updatedAt", order: "DESC" }} queryOptions={{ retry: false }}>
    <MobileListGuard>
      <TruncationNotice />
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <TextField source="position" />
        <TextField source="organization" />
        <TextField source="status" />
        <TextField source="userId" label="User UID" />
        <DateField source="updatedAt" showTime />
      </Datagrid>
    </MobileListGuard>
  </List>
);

export const MobileApplicationShow = () => (
  <Show queryOptions={{ retry: false }}>
    <MobileShowGuard>
      <SimpleShowLayout>
        <TextField source="applicationId" label="Application ID" />
        <TextField source="userId" label="User UID" />
        <TextField source="position" />
        <TextField source="organization" />
        <TextField source="status" />
        <TextField source="notes" multiline />
        <DateField source="createdAt" showTime />
        <DateField source="updatedAt" showTime />
      </SimpleShowLayout>
    </MobileShowGuard>
  </Show>
);
