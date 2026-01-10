const el = document.getElementById("chart-data");

const labels = JSON.parse(el.dataset.labels);
const data = JSON.parse(el.dataset.values);

const ctx = document.getElementById("listingChart").getContext("2d");

new Chart(ctx, {
  type: "line",
  data: {
    labels,
    datasets: [
      {
        label: "Listings per Day",
        data,
        tension: 0.4,
        fill: true,
      },
    ],
  },
  options: {
    responsive: true,
    plugins: {
      legend: { display: true },
    },
    scales: {
      y: {
        beginAtZero: true,
      },
    },
  },
});
