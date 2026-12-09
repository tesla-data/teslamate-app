import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { getStore } from '$lib/server/storage.ts';
import { readShare } from '$lib/server/service.ts';
import { sharedDayPage } from '$lib/server/shared-day.ts';

export const load = (async ({params,setHeaders,url}) => {
  setHeaders({'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'});
  const {car,category,file} = params;
  const snapshot = await readShare('/s/' + car + '/' + category + '/' + file, await getStore());
  if (!snapshot) error(404,'此分享链接不存在');
  return snapshot.kind==='day' ? sharedDayPage(snapshot,url.searchParams.get('record')) : {snapshot,record:null};
}) satisfies PageServerLoad;
