import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Card,
  CardContent,
  Grid,
  Stack,
  Typography,
  Skeleton,
} from "@mui/material";
import { useDataProvider } from "react-admin";
import Graph from "./chart/Graph";
import { MobileNotConfigured } from "./resources/MobileShared";

const number = (value) => Number(value || 0).toLocaleString();

function currencyAmounts(revenue = []) {
  if (!revenue.length) return "No successful revenue recorded";
  return revenue.map(({ amount, currency }) => {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(amount || 0));
    } catch {
      return `${number(amount)} ${currency}`;
    }
  }).join(" · ");
}

function MetricCard({ label, value, detail }) {
  return (
    <Card sx={{ height: "100%" }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        <Typography variant="h4" sx={{ mt: 1, fontWeight: 700 }}>{value}</Typography>
        {detail && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{detail}</Typography>}
      </CardContent>
    </Card>
  );
}

function ActivityPanel({ title, items, emptyText, renderItem }) {
  return (
    <Card sx={{ height: "100%" }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>{title}</Typography>
        {items?.length ? (
          <Stack spacing={1.25}>{items.map((item, index) => <Box key={item.id || index}>{renderItem(item)}</Box>)}</Stack>
        ) : <Typography variant="body2" color="text.secondary">{emptyText}</Typography>}
      </CardContent>
    </Card>
  );
}

export const Dashboard = () => {
  const dataProvider = useDataProvider();
  const [dashboard, setDashboard] = useState(null);
  const [recentUsers, setRecentUsers] = useState([]);
  const [recentBugReports, setRecentBugReports] = useState([]);
  const [recentReleases, setRecentReleases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await dataProvider.getDashboard();
        if (!active) return;
        setDashboard(result);
        const requests = [
          dataProvider.getList("users", {
            pagination: { page: 1, perPage: 5 },
            sort: { field: "createdAt", order: "DESC" },
            filter: {},
          }),
        ];
        if (result.mobileConfigured && result.mobile) {
          requests.push(
            dataProvider.getList("mobile-bug-reports", {
              pagination: { page: 1, perPage: 5 },
              sort: { field: "createdAt", order: "DESC" },
              filter: {},
            }),
            dataProvider.getList("mobile-releases", {
              pagination: { page: 1, perPage: 5 },
              sort: { field: "publishedAt", order: "DESC" },
              filter: {},
            }),
          );
        }
        const activity = await Promise.allSettled(requests);
        if (!active) return;
        setRecentUsers(activity[0].status === "fulfilled" ? activity[0].value.data : []);
        setRecentBugReports(activity[1]?.status === "fulfilled" ? activity[1].value.data : []);
        setRecentReleases(activity[2]?.status === "fulfilled" ? activity[2].value.data : []);
      } catch (loadError) {
        if (active) setError(loadError);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [dataProvider]);

  if (loading) return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Skeleton variant="text" width={220} height={48} sx={{ mb: 2 }} />
      <Grid container spacing={2} sx={{ mb: 3 }}>
        {[0, 1, 2, 3].map((item) => <Grid item xs={12} sm={6} lg={3} key={item}><Skeleton variant="rounded" height={112} /></Grid>)}
      </Grid>
      <Skeleton variant="rounded" height={360} />
    </Box>
  );
  if (error) return <Box sx={{ p: 3 }}><Alert severity="error">{error.message || "Dashboard data could not be loaded."}</Alert></Box>;
  if (!dashboard) return null;

  const web = dashboard.web || {};
  const mobile = dashboard.mobile;
  const mobileAvailable = Boolean(dashboard.mobileConfigured && mobile);
  const mobileFailure = dashboard.mobileConfigured && !mobile
    ? { mobile: true, status: 503, configured: true, message: dashboard.mobileError }
    : null;
  const webKpis = [
    { label: "Web users", value: number(web.users?.total), detail: `${number(web.users?.active)} active` },
    { label: "Resumes", value: number(web.resumes) },
    { label: "Templates", value: number(web.templates?.total), detail: `${number(web.templates?.active)} active and published` },
    { label: "Payments", value: number(web.payments?.total), detail: `${number(web.payments?.success)} successful · ${number(web.payments?.pending)} pending` },
  ];
  const mobileKpis = mobileAvailable ? [
    { label: "Mobile users", value: number(mobile.users) },
    { label: "Mobile documents", value: number(mobile.documents) },
    { label: "Applications", value: number(mobile.applications) },
    { label: "Bug reports", value: number(mobile.bugReports?.total), detail: `${number(mobile.bugReports?.open)} open · ${number(mobile.bugReports?.resolved)} resolved` },
    { label: "Mobile releases", value: number(mobile.releases) },
  ] : [];

  return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1} sx={{ mb: 3 }}>
        <Typography variant="h4">Overview</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ alignSelf: "center" }}>
          Updated {dashboard.generatedAt ? new Date(dashboard.generatedAt).toLocaleString() : "—"}
        </Typography>
      </Stack>

      <Typography variant="h6" sx={{ mb: 1.5 }}>Web platform</Typography>
      <Grid container spacing={2} sx={{ mb: 3 }}>
        {webKpis.map((item) => <Grid item xs={12} sm={6} lg={3} key={item.label}><MetricCard {...item} /></Grid>)}
        <Grid item xs={12} sm={6} lg={6}><MetricCard label="Successful revenue" value={currencyAmounts(web.revenue)} detail={web.revenueMayBeIncomplete ? "Partial: totals include only the first 10,000 successful payments. Grouped by currency; amounts are not converted." : "Grouped by currency; amounts are not converted."} /></Grid>
      </Grid>

      {!dashboard.mobileConfigured && <Box sx={{ mb: 3 }}><MobileNotConfigured configured={false} /></Box>}
      {mobileFailure && <Box sx={{ mb: 3 }}><MobileNotConfigured error={mobileFailure} /></Box>}
      {mobileAvailable && <>
        <Typography variant="h6" sx={{ mb: 1.5 }}>Mobile platform</Typography>
        <Grid container spacing={2} sx={{ mb: 3 }}>
          {mobileKpis.map((item) => <Grid item xs={12} sm={6} lg={3} key={item.label}><MetricCard {...item} /></Grid>)}
        </Grid>
      </>}

      <Grid container spacing={2}>
        <Grid item xs={12} lg={8}>
          <Card><CardContent><Graph series={dashboard.series || []} mobileAvailable={mobileAvailable} /></CardContent></Card>
        </Grid>
        <Grid item xs={12} lg={4}>
          <ActivityPanel
            title="Recent web users"
            items={recentUsers}
            emptyText="No recent users to display."
            renderItem={(user) => <><Typography variant="body2" fontWeight={600}>{user.name || user.email || user.uid || "Web user"}</Typography><Typography variant="caption" color="text.secondary">{user.createdAt ? new Date(user.createdAt).toLocaleString() : "Date unavailable"}</Typography></>}
          />
        </Grid>
        {mobileAvailable && <>
          <Grid item xs={12} md={6}>
            <ActivityPanel
              title="Recent mobile bug reports"
              items={recentBugReports}
              emptyText="No recent bug reports."
              renderItem={(report) => <><Typography variant="body2" fontWeight={600}>{report.title || report.category || "Bug report"}</Typography><Typography variant="caption" color="text.secondary">{report.status || "submitted"}{report.createdAt ? ` · ${new Date(report.createdAt).toLocaleString()}` : ""}</Typography></>}
            />
          </Grid>
          <Grid item xs={12} md={6}>
            <ActivityPanel
              title="Recent mobile releases"
              items={recentReleases}
              emptyText="No releases to display."
              renderItem={(release) => <><Typography variant="body2" fontWeight={600}>{release.versionName || `Version ${release.versionCode || ""}`}</Typography><Typography variant="caption" color="text.secondary">{release.channel || "Release"}{release.publishedAt ? ` · ${new Date(release.publishedAt).toLocaleString()}` : ""}</Typography></>}
            />
          </Grid>
        </>}
      </Grid>
    </Box>
  );
};
