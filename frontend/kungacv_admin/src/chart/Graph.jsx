import { useMemo, useState } from "react";
import { FormControl, InputLabel, MenuItem, Select, Stack, Typography } from "@mui/material";
import { BarChart } from "../../components/BarChart";

const metricOptions = [
  { value: "webUsers", label: "Web user sign-ups" },
  { value: "resumes", label: "Resumes created" },
  { value: "successfulPayments", label: "Successful payments" },
  { value: "mobileUsers", label: "Mobile user sign-ups", mobile: true },
  { value: "mobileDocuments", label: "Mobile documents created", mobile: true },
];

const Graph = ({ series = [], mobileAvailable = false }) => {
  const [metric, setMetric] = useState("webUsers");
  const options = metricOptions.filter((item) => !item.mobile || mobileAvailable);
  const selected = options.some((item) => item.value === metric) ? metric : "webUsers";
  const selectedLabel = metricOptions.find((item) => item.value === selected)?.label || "Metric";

  const chartData = useMemo(() => ({
    labels: series.map((item) => item.date),
    datasets: [{
      label: selectedLabel,
      data: series.map((item) => Number(item[selected] || 0)),
      backgroundColor: "#FFD23F",
      borderColor: "#17202A",
      borderWidth: 1,
      borderRadius: 4,
    }],
  }), [series, selected, selectedLabel]);

  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between">
        <Typography variant="h6">Last 30 days</Typography>
        <FormControl size="small" sx={{ minWidth: 220 }}>
          <InputLabel id="dashboard-metric-label">Metric</InputLabel>
          <Select labelId="dashboard-metric-label" value={selected} label="Metric" onChange={(event) => setMetric(event.target.value)}>
            {options.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
          </Select>
        </FormControl>
      </Stack>
      <BarChart chartData={chartData} />
    </Stack>
  );
};

export default Graph;
