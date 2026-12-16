do $$begin if exists(select from t100_private.g8_watch) then raise exception 'Preserve watch history';end if;end $$;
drop function public.t154_test_watch;
drop function t100_private.g8_levels;
drop table public.t154_test_inbox;
drop table t100_private.g8_watch;
