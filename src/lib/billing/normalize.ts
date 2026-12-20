export type BillingEventType =
  | "purchase_approved"
  | "subscription_renewed"
  | "subscription_canceled"
  | "refunded"
  | "chargeback"
  | "payment_failed"
  | "unknown";

export type NormalizedBillingEvent = {
  provider: string;
  eventType: BillingEventType;
  rawEventName: string | null;
  buyerEmail: string | null;
  externalSubscriptionId: string | null;
  externalCustomerId: string | null;
  productRef: string | null;
  amountCents: number | null;
  periodEnd: string | null;
  raw: any;
};
