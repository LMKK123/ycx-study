-- Built-in definitions are managed separately from uploaded custom models.
-- No inventory, earned history or storage objects are changed by this migration.
CREATE TABLE public.collection_builtin_catalog (
  id text PRIMARY KEY,
  definition jsonb NOT NULL CHECK (definition->>'id'=id AND definition->'builtin'='true'::jsonb)
);
ALTER TABLE public.collection_builtin_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collection_builtin_catalog FROM PUBLIC,anon,authenticated;
INSERT INTO public.collection_builtin_catalog(id,definition)
SELECT entry->>'id',entry FROM jsonb_array_elements($catalog$[{"id":"voyager","name":"远行手提箱","quality":"white","shape":"case","color":"#997755","description":"把今天学到的知识，装进行囊。","builtin":true,"season":1,"targets":null},{"id":"little-planet","name":"桌上行星","quality":"white","shape":"planet","color":"#a8bbb0","description":"每一圈轨道，都是一次温柔的重复。","builtin":true,"season":1,"targets":null},{"id":"memory-book","name":"记忆之书","quality":"white","shape":"book","color":"#b48563","description":"每一页，都留下了认真学习的痕迹。","builtin":true,"season":1,"targets":null},{"id":"forest-vase","name":"林间陶瓶","quality":"green","shape":"vase","color":"#8eac85","description":"收藏一小片森林的安静。","builtin":true,"season":1,"targets":null},{"id":"explorer","name":"探索者望远镜","quality":"green","shape":"telescope","color":"#adbc96","description":"好奇心，让远方近了一点。","builtin":true,"season":1,"targets":null},{"id":"ocean-crystal","name":"深海晶簇","quality":"blue","shape":"crystal","color":"#72b8cd","description":"从深海带回的一束蓝色微光。","builtin":true,"season":1,"targets":null},{"id":"moon-clock","name":"月相时计","quality":"blue","shape":"clock","color":"#8babc8","description":"记录坚持，也为休息留出时间。","builtin":true,"season":1,"targets":null},{"id":"sun-instrument","name":"日曜天球仪","quality":"gold","shape":"armillary","color":"#e4be68","description":"小小的书桌，也能容下整个宇宙。","builtin":true,"season":1,"targets":null},{"id":"golden-cup","name":"曙光奖杯","quality":"gold","shape":"cup","color":"#dabb6f","description":"献给每一次重新尝试的勇气。","builtin":true,"season":1,"targets":null},{"id":"phoenix","name":"战术毛毛虫","quality":"red","shape":"caterpillar","color":"#76b8cf","description":"戴好战术头盔的小小探索者，带着勇气继续前进。","imageUrl":"/collectibles/tactical-caterpillar-original-v2.png","modelUrl":"/collectibles/tactical-caterpillar-original-v2.glb","roomRotationY":1.5707963267948966,"builtin":true,"season":1,"targets":null},{"id":"paper-plane","name":"纸翼信使","season":2,"quality":"white","shape":"paper-plane","color":"#cadbdc","description":"把一个小小的想法，折成飞向远方的翅膀。","builtin":true,"targets":null},{"id":"pencil-cup","name":"彩铅笔筒","season":2,"quality":"white","shape":"pencil-cup","color":"#d79a67","description":"五颜六色的笔尖，准备画出下一个好点子。","builtin":true,"targets":null},{"id":"sailboat","name":"乘风帆船","season":2,"quality":"white","shape":"sailboat","color":"#73a9b5","description":"扬起小帆，把每一天的进步送向新海岸。","builtin":true,"targets":null},{"id":"camera","name":"胶片相机","season":2,"quality":"white","shape":"camera","color":"#9a8879","description":"咔嚓一声，收藏发现新知识的瞬间。","builtin":true,"targets":null},{"id":"cactus","name":"沙漠花园","season":2,"quality":"green","shape":"cactus","color":"#7daa80","description":"慢慢长大，也能在自己的季节开花。","builtin":true,"targets":null},{"id":"windmill","name":"田野风车","season":2,"quality":"green","shape":"windmill","color":"#a7b886","description":"让好奇的风，推着四片叶子轻轻转动。","builtin":true,"targets":null},{"id":"teapot","name":"午后茶壶","season":2,"quality":"green","shape":"teapot","color":"#8fb5ac","description":"认真之后歇一歇，让灵感在茶香里冒泡。","builtin":true,"targets":null},{"id":"mushroom-house","name":"蘑菇小屋","season":2,"quality":"green","shape":"mushroom-house","color":"#c77d62","description":"林间亮着一扇小窗，等你带来今天的新故事。","builtin":true,"targets":null},{"id":"rocket","name":"星航火箭","season":2,"quality":"blue","shape":"rocket","color":"#84b8d2","description":"倒数三秒，带着勇气和问题一起出发。","builtin":true,"targets":null},{"id":"submarine","name":"深潜探测艇","season":2,"quality":"blue","shape":"submarine","color":"#d4b66b","description":"穿过深蓝海水，寻找还没有见过的答案。","builtin":true,"targets":null},{"id":"jellyfish","name":"流光水母","season":2,"quality":"blue","shape":"jellyfish","color":"#9a9ddd","description":"柔软的触须，牵着深海里一串闪亮的梦。","builtin":true,"targets":null},{"id":"snow-globe","name":"极地雪景球","season":2,"quality":"blue","shape":"snow-globe","color":"#9bcbd3","description":"把一场安静的雪，留在掌心的小小世界。","builtin":true,"targets":null},{"id":"castle","name":"晨曦城堡","season":2,"quality":"gold","shape":"castle","color":"#d9bd78","description":"一块块积累的知识，筑成迎接晨光的城堡。","builtin":true,"targets":null},{"id":"airship","name":"云端飞艇","season":2,"quality":"gold","shape":"airship","color":"#d7ad66","description":"乘着金色气囊，去云朵背后看看。","builtin":true,"targets":null},{"id":"hourglass","name":"星砂沙漏","season":2,"quality":"gold","shape":"hourglass","color":"#dcb96c","description":"一粒星砂，一点收获，时间会看见你的坚持。","builtin":true,"targets":null},{"id":"mechanical-owl","name":"发条猫头鹰","season":2,"quality":"gold","shape":"mechanical-owl","color":"#bd9a5a","description":"转动发条，睁大眼睛，把世界看得更仔细。","builtin":true,"targets":null},{"id":"dragon","name":"赤焰幼龙","season":2,"quality":"red","shape":"dragon","color":"#bd665f","description":"还不会喷大火的小龙，已经学会勇敢尝试。","builtin":true,"targets":null},{"id":"phoenix-bird","name":"不灭火鸟","season":2,"quality":"red","shape":"phoenix-bird","color":"#e8a052","description":"每一次重新振翅，都闪着比昨天更亮的光。","builtin":true,"targets":null},{"id":"moon-palace","name":"月宫琼楼","season":2,"quality":"red","shape":"moon-palace","color":"#b1bddc","description":"月牙托起一座宫殿，盛满遥远又温柔的想象。","builtin":true,"targets":null},{"id":"star-whale","name":"星海鲸","season":2,"quality":"red","shape":"star-whale","color":"#778dc9","description":"游过星河的鲸，把所有小小的梦想背在身上。","builtin":true,"targets":null}]$catalog$::jsonb) entry;

CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text,p_include_deleted boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  RETURN coalesce((SELECT jsonb_agg(definition ORDER BY id) FROM (
    SELECT id,definition FROM public.collection_catalog
    UNION ALL SELECT id,definition FROM public.collection_builtin_catalog
  ) items WHERE p_include_deleted OR definition->'deleted' IS DISTINCT FROM 'true'::jsonb),'[]'::jsonb);
END $$;

-- Legacy pages append this catalog to their own built-ins; avoid duplicates there.
CREATE OR REPLACE FUNCTION public.get_collection_catalog(p_user text,p_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  RETURN coalesce((SELECT jsonb_agg(definition ORDER BY created_at,id) FROM public.collection_catalog
    WHERE definition->'deleted' IS DISTINCT FROM 'true'::jsonb),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.delete_collection_item(p_user text,p_token text,p_item_id text,p_expected jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; retired jsonb; builtin_item boolean := false;
BEGIN
  PERFORM public.require_growth_session(p_user,p_token);
  SELECT definition INTO saved FROM public.collection_catalog WHERE id=p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    -- Server-side lookup decides the scope; client flags cannot widen permissions.
    PERFORM public.verify_collection_admin(p_user,p_token);
    SELECT definition INTO saved FROM public.collection_builtin_catalog WHERE id=p_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '这件藏品不存在，请刷新奖池' USING ERRCODE='22023'; END IF;
    builtin_item := true;
  ELSE
    PERFORM public.authorize_collection_import(p_user,p_token,saved->'targets');
  END IF;
  IF saved->'deleted'='true'::jsonb THEN RETURN saved; END IF;
  IF saved IS DISTINCT FROM p_expected
  THEN RAISE EXCEPTION '藏品信息已被其他页面修改，请刷新奖池后重新确认删除' USING ERRCODE='40001'; END IF;
  retired := saved || jsonb_build_object('deleted',true,'deletedAt',now(),'deletedBy',p_user);
  IF builtin_item THEN
    UPDATE public.collection_builtin_catalog SET definition=retired WHERE id=p_item_id;
  ELSE
    UPDATE public.collection_catalog SET definition=retired WHERE id=p_item_id;
  END IF;
  RETURN retired;
END $$;
REVOKE ALL ON FUNCTION public.delete_collection_item(text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_collection_item(text,text,text,jsonb) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
