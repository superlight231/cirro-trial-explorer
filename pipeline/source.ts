import { formatDate } from '../src/data/format.ts'

/** Which ClinicalTrials.gov records the explorer is built from. */
export const SOURCE = {
  name: 'ClinicalTrials.gov',
  apiUrl: 'https://clinicaltrials.gov/api/v2/studies',
  condition: 'glioblastoma',
  // Matches on actual or estimated start dates. Every match is downloaded, so the set is complete.
  startDateFrom: '2023-01-01',
  // Registry order, which list ties keep. Builds stay reproducible because they read the stored download.
  sort: '@relevance',
  // Only the fields the explorer uses; full records are ~2x larger, mostly site contacts.
  fields: [
    'NCTId', 'BriefTitle', 'OfficialTitle', 'Acronym',
    'OverallStatus', 'StatusVerifiedDate', 'WhyStopped',
    'StartDate', 'StartDateType', 'PrimaryCompletionDate', 'PrimaryCompletionDateType',
    'CompletionDate', 'CompletionDateType', 'StudyFirstPostDate', 'LastUpdatePostDate',
    'LeadSponsorName', 'LeadSponsorClass',
    'BriefSummary', 'DetailedDescription', 'Condition', 'Keyword',
    'StudyType', 'Phase', 'EnrollmentCount', 'EnrollmentType',
    'InterventionType', 'InterventionName',
    'PrimaryOutcomeMeasure', 'PrimaryOutcomeTimeFrame',
    'EligibilityCriteria', 'HealthyVolunteers', 'Sex', 'MinimumAge', 'MaximumAge',
    'LocationCountry', 'LocationFacility', 'HasResults',
  ],
}

/** Human-readable description of the query, shown in the UI. */
export const SOURCE_QUERY = `Every study ClinicalTrials.gov finds for “${SOURCE.condition}” that started, or is scheduled to start, on or after ${formatDate(SOURCE.startDateFrom)}`

/**
 * Builds the API request URL for the configured query.
 * @param pageToken - Token for the next page; omitted for the first page
 * @returns The request URL
 */
export function sourceRequestUrl(pageToken?: string): URL {
  const url = new URL(SOURCE.apiUrl)
  url.searchParams.set('query.cond', SOURCE.condition)
  url.searchParams.set('filter.advanced', `AREA[StartDate]RANGE[${SOURCE.startDateFrom},MAX]`)
  url.searchParams.set('sort', SOURCE.sort)
  url.searchParams.set('fields', SOURCE.fields.join(','))
  url.searchParams.set('pageSize', '1000')
  url.searchParams.set('countTotal', 'true')
  if (pageToken) url.searchParams.set('pageToken', pageToken)
  return url
}

/** Public search page equivalent to the API query. */
export const SOURCE_SEARCH_URL = `https://clinicaltrials.gov/search?cond=${encodeURIComponent(SOURCE.condition)}&start=${SOURCE.startDateFrom}_`
