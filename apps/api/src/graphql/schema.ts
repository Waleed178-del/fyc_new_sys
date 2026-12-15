import { buildSchema, graphql } from 'graphql';
import { ChecklistStatus } from '@fyc/shared';
import { AviationLedger } from '../store/ledger.js';

export const schema = buildSchema(`
  type Aircraft {
    id: ID!
    registration: String!
    icaoType: String!
    model: String!
    mtowLbs: Int!
    tier: String!
    monthlyLicenseEur: Int!
    status: String!
    homeBase: String!
    activeMelCount: Int!
    nextCheckHours: Int!
  }

  type OpsChecklistItem {
    id: ID!
    label: String!
    category: String!
    status: String!
    updatedBy: String!
    updatedAt: String!
  }

  type FlightLeg {
    id: ID!
    flightNumber: String!
    aircraftId: String!
    registration: String!
    departureIcao: String!
    arrivalIcao: String!
    stdUtc: String!
    staUtc: String!
    status: String!
    flightType: String!
    paxCount: Int!
    captainId: String
    firstOfficerId: String
    checklists: [OpsChecklistItem!]!
    movementMessages: [String!]!
    version: Int!
  }

  type CrewMember {
    id: ID!
    code: String!
    name: String!
    rank: String!
    baseIcao: String!
    aircraftRatings: [String!]!
    fdpHoursLast24h: Float!
    maxFdpHours: Float!
    flightHoursLast28d: Float!
    maxFlightHours28d: Float!
    restRemainingHours: Float!
    currencyExpiringSoon: Boolean!
    status: String!
  }

  type MelItem {
    id: ID!
    aircraftId: String!
    registration: String!
    ataChapter: String!
    category: String!
    description: String!
    dueDateUtc: String!
    status: String!
  }

  type CharterQuote {
    id: ID!
    reference: String!
    clientName: String!
    aircraftId: String!
    route: String!
    departureDateUtc: String!
    priceEur: Int!
    taxEur: Int!
    avinodeSynced: Boolean!
    status: String!
  }

  type UpsertFlightResult {
    action: String!
    flight: FlightLeg!
  }

  type Query {
    fleet: [Aircraft!]!
    flights: [FlightLeg!]!
    crew: [CrewMember!]!
    melItems: [MelItem!]!
    quotes: [CharterQuote!]!
  }

  type Mutation {
    upsertFlightLeg(
      id: ID
      flightNumber: String!
      aircraftId: String!
      departureIcao: String!
      arrivalIcao: String!
      stdUtc: String!
      staUtc: String!
      paxCount: Int
      idempotencyKey: String
      expectedVersion: Int
    ): UpsertFlightResult!

    updateChecklistItem(
      flightId: ID!
      itemId: ID!
      status: String!
      actor: String!
    ): FlightLeg!
  }
`);

export async function executeGraphql(ledger: AviationLedger, query: string, variables?: Record<string, unknown>) {
  const rootValue = {
    fleet: () => ledger.fleet,
    flights: () => ledger.flights,
    crew: () => ledger.crew,
    melItems: () => ledger.melItems,
    quotes: () => ledger.quotes,
    upsertFlightLeg: (args: {
      id?: string;
      flightNumber: string;
      aircraftId: string;
      departureIcao: string;
      arrivalIcao: string;
      stdUtc: string;
      staUtc: string;
      paxCount?: number;
      idempotencyKey?: string;
      expectedVersion?: number;
    }) => ledger.upsertFlightLeg(args),
    updateChecklistItem: (args: { flightId: string; itemId: string; status: ChecklistStatus; actor: string }) =>
      ledger.updateChecklistItem(args.flightId, args.itemId, args.status, args.actor),
  };

  return graphql({ schema, source: query, rootValue, variableValues: variables });
}
