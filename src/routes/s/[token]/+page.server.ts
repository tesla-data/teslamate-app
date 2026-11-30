import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { getStore } from '$lib/server/storage.ts';
import { readShare } from '$lib/server/service.ts';

export const load = (async ({params,setHeaders}) => {
  setHeaders({'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'});
  const trip = await readShare(params.token, await getStore());
  if (!trip) error(404,'此分享链接不存在');
  return {trip};
}) satisfies PageServerLoad;
