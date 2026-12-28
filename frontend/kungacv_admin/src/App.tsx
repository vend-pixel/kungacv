import * as React from "react";
import { Admin, Resource } from "react-admin";
import { authProvider } from "./AuthProvider";
import dataProvider from "./dataProvider";
import { Login, Layout } from "./layout";
import { Dashboard } from "./Dashboard";
import { lightTheme } from "./layout/themes";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import PaidIcon from "@mui/icons-material/Paid";
import ContentPasteIcon from "@mui/icons-material/ContentPaste";
import PaymentIcon from "@mui/icons-material/Payment";
import {
  PricingCreate,
  PricingEdit,
  PricingList,
} from "./resources/Pricing";
import {
  TemplateCreate,
  TemplateEdit,
  TemplateList,
} from "./resources/Templates";
import { PaymentList, PaymentShow } from "./resources/Payments";
import { UserCreate, UserEdit, UserList } from "./resources/Users";
import { MobileUserList, MobileUserShow } from "./resources/MobileUsers";
import { MobileDocumentList, MobileDocumentShow } from "./resources/MobileDocuments";
import { MobileApplicationList, MobileApplicationShow } from "./resources/MobileApplications";
import { MobileReleaseList, MobileReleaseShow } from "./resources/MobileReleases";
import { MobileConfigPage } from "./resources/MobileConfig";
import { MobileBugReportList, MobileBugReportShow } from "./resources/MobileBugReports";
import { MobileAuditLogList } from "./resources/MobileAuditLogs";
import AndroidIcon from "@mui/icons-material/Android";
import DescriptionIcon from "@mui/icons-material/Description";
import WorkOutlineIcon from "@mui/icons-material/WorkOutline";
import SystemUpdateAltIcon from "@mui/icons-material/SystemUpdateAlt";
import SettingsIcon from "@mui/icons-material/Settings";
import BugReportIcon from "@mui/icons-material/BugReport";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";

const App = () => (
  <Admin
    dataProvider={dataProvider}
    authProvider={authProvider}
    dashboard={Dashboard}
    loginPage={Login}
    layout={Layout}
    disableTelemetry
    theme={lightTheme}
  >
    <Resource
      name="templates"
      list={TemplateList}
      create={TemplateCreate}
      edit={TemplateEdit}
      icon={ContentPasteIcon}
    />
    <Resource
      name="users"
      list={UserList}
      create={UserCreate}
      edit={UserEdit}
      icon={PeopleAltIcon}
    />
    <Resource
      name="pricing"
      list={PricingList}
      create={PricingCreate}
      edit={PricingEdit}
      icon={PaidIcon}
    />
    <Resource
      name="payments"
      list={PaymentList}
      show={PaymentShow}
      icon={PaymentIcon}
    />
    <Resource name="mobile-users" options={{ label: "Mobile users" }} list={MobileUserList} show={MobileUserShow} icon={AndroidIcon} />
    <Resource name="mobile-documents" options={{ label: "Mobile documents" }} list={MobileDocumentList} show={MobileDocumentShow} icon={DescriptionIcon} />
    <Resource name="mobile-applications" options={{ label: "Mobile applications" }} list={MobileApplicationList} show={MobileApplicationShow} icon={WorkOutlineIcon} />
    <Resource name="mobile-releases" options={{ label: "Mobile releases" }} list={MobileReleaseList} show={MobileReleaseShow} icon={SystemUpdateAltIcon} />
    <Resource name="mobile-config" options={{ label: "Platform config" }} list={MobileConfigPage} icon={SettingsIcon} />
    <Resource name="mobile-bug-reports" options={{ label: "Mobile bug reports" }} list={MobileBugReportList} show={MobileBugReportShow} icon={BugReportIcon} />
    <Resource name="mobile-audit-logs" options={{ label: "Mobile audit logs" }} list={MobileAuditLogList} icon={ReceiptLongIcon} />
  </Admin>
);

export default App;
