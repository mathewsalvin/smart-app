import type { Recommendation, Ticket } from '../shared/types.js';

/** Rule-based next action + draft reply, keyed on severity, tier, category and SLA state. */
export function recommend(t: Ticket): Recommendation {
  const breached = !['RESOLVED', 'CLOSED', 'WAITING_ON_CUSTOMER'].includes(t.status) && new Date(t.slaDeadline).getTime() < Date.now();
  const enterprise = t.customerTier === 'ENTERPRISE';
  const critical = t.severity === 'CRITICAL' || t.severity === 'HIGH';
  const agent = t.assigneeName ?? 'your support team';

  let nextAction: string;
  let body: string;

  if (t.status === 'RESOLVED' || t.status === 'CLOSED') {
    nextAction = 'No action needed. Confirm the customer is satisfied and close the ticket if still open.';
    body = `We have marked your request "${t.title}" as resolved. If anything still looks off, reply here and we will reopen it right away.`;
  } else if (t.status === 'WAITING_ON_CUSTOMER') {
    nextAction = 'Send a polite follow-up. If there is no reply within 48h, offer a call or close as unresponsive.';
    body = `We are still waiting on the information we requested for "${t.title}". Once we have it we can continue immediately. Would a quick call help move this along?`;
  } else if (t.clusterTag) {
    nextAction = 'Link to the active incident, share the shared status page update, and avoid duplicate investigation. Join the incident channel.';
    body = `We are aware that several customers are seeing the same issue as your report "${t.title}" and an incident team is actively working on it. We will update you every 30 minutes until it is resolved.`;
  } else if (t.category === 'SECURITY') {
    nextAction = `${critical ? 'Treat as a live incident: loop in the security on-call now. ' : ''}Confirm scope with the customer, rotate affected credentials, and preserve logs.`;
    body = `Thank you for flagging this. We take security reports very seriously. Please rotate any potentially affected credentials now; our security team is reviewing logs for "${t.title}" and will update you within the hour.`;
  } else if (t.category === 'OUTAGE') {
    nextAction = 'Confirm impact and start time, engage engineering on-call, and post status updates on a fixed cadence.';
    body = `We have confirmed the issue described in "${t.title}" and engineering is investigating. We will share an update within 30 minutes.`;
  } else if (t.category === 'BILLING') {
    nextAction = 'Verify the charge in the billing system, issue a credit or refund if confirmed, and send written confirmation.';
    body = `Thanks for raising "${t.title}". We are reviewing your invoice and will confirm any correction or credit within one business day.`;
  } else if (t.category === 'FEATURE_REQUEST') {
    nextAction = 'Log the request with the product team, set expectations on timing, and offer a workaround if one exists.';
    body = `Thank you for the suggestion regarding "${t.title}". I have shared it with our product team and will let you know if it is scheduled.`;
  } else {
    nextAction = 'Reproduce the bug, collect logs/screenshots, and either fix or hand off to engineering with the reproduction steps.';
    body = `Thanks for reporting "${t.title}". We are working on reproducing it and will update you as soon as we have a fix or workaround.`;
  }

  if (breached && t.status !== 'RESOLVED' && t.status !== 'CLOSED') {
    nextAction = `SLA is breached: reply to the customer now and ${enterprise ? 'notify the Team Lead and account manager. ' : 'notify the Team Lead. '}${nextAction}`;
    body = `We apologise for the delay in getting back to you. ${body}`;
  } else if (enterprise && critical && t.status !== 'RESOLVED' && t.status !== 'CLOSED') {
    nextAction = `Enterprise + ${t.severity.toLowerCase()} severity: respond within the hour and consider escalating. ${nextAction}`;
  }

  const draftReply = `Hi ${t.customerName} team,\n\n${body}\n\nBest regards,\n${agent}\nReference: ${t.ticketNumber}`;
  return { nextAction, draftReply };
}
