<script lang="ts">
  import type { Point } from './types.ts';
  type Coordinates = Pick<Point,'lat'|'lon'>;
  type Projected = {x:number; y:number; id:Point['driveId']; time:number};
  export let positions: readonly Point[] = [];
  export let highlight: Coordinates | undefined = undefined;
  export let marker: Coordinates & {icon:string; label:string; grayscale?:boolean} | undefined = undefined;
  const defaultWidth=800,defaultHeight=350,tileSize=256;
  let viewportWidth=0,containerWidth=0;
  let offset=0, dx=0,dy=0;
  let dragging: {x:number; y:number; dx:number; dy:number} | null = null;
  let svg: SVGSVGElement;
  function projectLocation({lat,lon}: Coordinates) {
    if(lat==null || lon==null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) || Math.abs(lat)>90 || Math.abs(lon)>180) return null;
    const rad=Math.min(85.0511,Math.max(-85.0511,lat))*Math.PI/180;
    return {x:(Number(lon)+180)/360,y:(1-Math.asinh(Math.tan(rad))/Math.PI)/2};
  }
  function project(points: readonly Point[]): Projected[]{
    const result: Projected[]=[];
    let previous: number | undefined;
    for(const p of points || []){
      const location=projectLocation(p);
      if(!location)continue;
      let {x}=location;
      if(previous!=null)x+=Math.round(previous-x);
      previous=x;
      result.push({x,y:location.y,id:p.driveId,time:p.time});
    }
    return result;
  }
  function bounds(pts: Projected[],width:number,height:number){
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const p of pts){left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);}
    const ratio=Math.min(width*.8875/Math.max(1e-8,right-left),height*(285/350)/Math.max(1e-8,bottom-top));
    return {zoom:Math.min(16,Math.max(1,Math.floor(Math.log2(ratio/tileSize)))),x:(left+right)/2,y:(top+bottom)/2};
  }
  function reset(){offset=0;dx=0;dy=0;}
  $: compact=viewportWidth>0 && viewportWidth<=760 && containerWidth>0;
  $: width=compact ? containerWidth : defaultWidth;
  $: height=compact ? Math.max(180,Math.round(width*defaultHeight/defaultWidth))+(marker ? 0 : 48) : defaultHeight;
  $: projected=project(positions);
  $: markerPosition=marker ? projectLocation(marker) : null;
  $: {projected;markerPosition;width;height;reset();}
  $: box=markerPosition ? {...markerPosition,zoom:16} : bounds(projected,width,height);
  $: highlighted=highlight ? projectLocation(highlight) : null;
  $: z=Math.max(1,Math.min(19,box.zoom+offset));
  $: size=tileSize*2**z;
  $: left=box.x*size-width/2-dx;
  $: top=box.y*size-height/2-dy;
  function tiles(z:number,left:number,top:number,width:number,height:number){
    if(!Number.isFinite(left)||!Number.isFinite(top))return [];
    const items=[],n=2**z;
    for(let y=Math.max(0,Math.floor(top/tileSize));y<=Math.min(n-1,Math.floor((top+height)/tileSize));y++)
      for(let x=Math.floor(left/tileSize);x<=Math.floor((left+width)/tileSize);x++)
        items.push({url:'https://tile.openstreetmap.org/'+z+'/'+((x%n+n)%n)+'/'+y+'.png',x:x*tileSize-left,y:y*tileSize-top});
    return items;
  }
  function svgPath(points:Projected[],size:number,left:number,top:number) {
    let prev: Projected | undefined, lastX=NaN, lastY=NaN;
    const path: string[]=[];
    for(const p of points){
      const move=!prev||prev.id!==p.id||(p.time-prev.time)>600000;
      const x=p.x*size-left,y=p.y*size-top;
      if(move||Math.abs(x-lastX)+Math.abs(y-lastY)>.8||p===points.at(-1)){
        path.push((move?'M':'L')+x.toFixed(1)+' '+y.toFixed(1));lastX=x;lastY=y;
      }
      prev=p;
    }
    return path.join(' ');
  }
  function zoom(by:number){const next=Math.max(1,Math.min(19,z+by));const mult=2**(next-z);dx*=mult;dy*=mult;offset=next-box.zoom;}
  function down(e:PointerEvent){svg.setPointerCapture(e.pointerId);dragging={x:e.clientX,y:e.clientY,dx,dy};}
  function move(e:PointerEvent){if(!dragging)return;const b=svg.getBoundingClientRect();dx=dragging.dx+(e.clientX-dragging.x)*width/b.width;dy=dragging.dy+(e.clientY-dragging.y)*height/b.height;}
</script>
<svelte:window bind:innerWidth={viewportWidth}/>
{#if markerPosition || projected.length}
<div class="map" bind:clientWidth={containerWidth}>
<svg bind:this={svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={marker?.label ?? '行程轨迹地图'} on:pointerdown={down} on:pointermove={move} on:pointerup={()=>dragging=null} on:pointercancel={()=>dragging=null}>
  {#each tiles(z,left,top,width,height) as t (t.url + ':' + t.x)}<image href={t.url} x={t.x} y={t.y} width={tileSize} height={tileSize}/>{/each}
  {#if projected.length}
    <path d={svgPath(projected,size,left,top)} fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d={svgPath(projected,size,left,top)} fill="none" stroke="#107761" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
    {#each [projected[0],projected[projected.length-1]] as p,i}<circle cx={p.x*size-left} cy={p.y*size-top} r="5.5" fill={i?'#bc542d':'#08795f'} stroke="white" stroke-width="2"><title>{i?'终点':'起点'}</title></circle>{/each}
    {#if highlighted}
      {@const wrappedX = highlighted.x + Math.round(box.x - highlighted.x)}
      <circle cx={wrappedX*size-left} cy={highlighted.y*size-top} r="7" fill="#2563eb" stroke="white" stroke-width="2.5" pointer-events="none"><title>当前采样位置</title></circle>
    {/if}
  {/if}
</svg>
{#if marker && markerPosition}
  <img class="marker" class:grayscale={marker.grayscale} src={marker.icon} alt=""
    style:left={((markerPosition.x*size-left)/width*100)+'%'} style:top={((markerPosition.y*size-top)/height*100)+'%'}/>
{/if}
<div class="controls"><button aria-label="放大地图" on:click={()=>zoom(1)}>＋</button><button aria-label="缩小地图" on:click={()=>zoom(-1)}>−</button><button on:click={reset}>{marker?'复位':'全程'}</button></div>
<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
</div>
{:else}<div class="empty">暂无位置数据</div>{/if}
<style>
.marker{position:absolute;width:18px;height:auto;transform:translate(-50%,-94%);pointer-events:none}.marker.grayscale{filter:grayscale(1)}
.map{position:relative;overflow:hidden;border-radius:10px;background:#dfe9e4}.map svg{width:100%;height:auto;display:block;touch-action:none;cursor:grab}.map svg:active{cursor:grabbing}.controls{position:absolute;top:9px;right:9px;display:flex;gap:2px}.controls button,.map a{background:#fff;color:#23463c;border:0}.controls button{font:inherit;font-size:13px;min-width:29px;padding:5px;cursor:pointer;border-radius:3px}.map a{position:absolute;bottom:0;right:0;font:10px sans-serif;padding:3px}.empty{padding:1.5rem;color:var(--muted,#747975)}:global([data-theme=dark]) .map image{filter:invert(.91) hue-rotate(173deg) saturate(.6)}
</style>
