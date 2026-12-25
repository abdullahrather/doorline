import { said } from "./pages";

/** What was measured, taken from the page that says how. */

const load = "docs/load-testing.md";

export const headlines = [
  { figure: said(load, "1,000 of 1,000"), what: "tickets sold in a rush of 10,000 buyers, each exactly once", page: "load-testing" },
  { figure: said(load, "6,937 times"), what: "a buyer lost a seat to someone faster, and still no seat was sold twice", page: "load-testing" },
  { figure: said(load, "324 ms"), what: "or less for 95 of 100 orders, while 200 buyers wanted the same ticket at a time", page: "load-testing" },
];
