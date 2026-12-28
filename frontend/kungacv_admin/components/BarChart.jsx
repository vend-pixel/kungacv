import "chart.js/auto";
import { Bar } from "react-chartjs-2";

export const BarChart = ({ chartData }) => {
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    font: { family: "'Nunito', sans-serif" },
    plugins: {
      legend: { display: false },
      tooltip: { mode: "index", intersect: false },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { maxTicksLimit: 10, maxRotation: 0, color: "#4B5563", font: { family: "'Nunito', sans-serif" } },
      },
      y: {
        beginAtZero: true,
        grid: { color: "#7B8494" },
        ticks: { precision: 0, color: "#4B5563", font: { family: "'Nunito', sans-serif" } },
      },
    },
  };
  return (
    <div style={{ height: 320, minWidth: 0, position: "relative" }}>
      <Bar data={chartData} options={options} />
    </div>
  );
};
