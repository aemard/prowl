/** The description and conversation of the pull request on the full page. */
import { fetchDiscussion } from '../../lib/github/discussion';
import { onDemand } from './onDemand';

export const { entries: discussions, load: loadDiscussion } = onDemand(
  ({ updatedAt }) => updatedAt,
  fetchDiscussion,
);
