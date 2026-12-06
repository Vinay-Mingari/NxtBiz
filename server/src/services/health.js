export function calculateBusinessHealth({
  customerSatisfaction = 75,
  responseTime = 75,
  invoiceCollection = 75,
  ticketResolution = 75,
  leadConversion = 75,
  meetingMomentum = 75,
}) {
  const factors = {
    customerSatisfaction: Math.round(Math.max(0, Math.min(100, customerSatisfaction))),
    responseTime: Math.round(Math.max(0, Math.min(100, responseTime))),
    invoiceCollection: Math.round(Math.max(0, Math.min(100, invoiceCollection))),
    leadConversion: Math.round(Math.max(0, Math.min(100, leadConversion))),
    ticketResolution: Math.round(Math.max(0, Math.min(100, ticketResolution))),
    meetingMomentum: Math.round(Math.max(0, Math.min(100, meetingMomentum))),
  };
  const score = Math.round(
    factors.customerSatisfaction * 0.28
    + factors.responseTime * 0.16
    + factors.invoiceCollection * 0.20
    + factors.ticketResolution * 0.20
    + factors.leadConversion * 0.16,
  );
  return { score, factors };
}
