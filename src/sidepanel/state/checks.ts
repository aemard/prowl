/** The checks of the pull request on the full page, with their steps and reports. */
import { fetchChecks } from '../../lib/github/checks';
import { onDemand } from './onDemand';
import { detailKey } from './prDetail';

export const { entries: checkGroups, load: loadChecks } = onDemand(detailKey, fetchChecks);
