// Provider responses stay server-side. Forward only short-lived relay credentials.
export const RELAY_TTL_SECONDS=420;
export function cloudflareRelayServers(response){
 if(!Array.isArray(response?.iceServers))throw Error('Relay unavailable');
 const iceServers=response.iceServers.flatMap(server=>{
  const urls=(Array.isArray(server?.urls)?server.urls:[server?.urls]).filter(url=>typeof url==='string'&&/^turns?:turn\.cloudflare\.com(?::\d+)?(?:\?transport=(?:udp|tcp))?$/i.test(url));
  if(!urls.length||typeof server.username!=='string'||!server.username||typeof server.credential!=='string'||!server.credential)return [];
  return [{urls,username:server.username,credential:server.credential}];
 });
 if(!iceServers.length)throw Error('Relay unavailable');
 return iceServers;
}
