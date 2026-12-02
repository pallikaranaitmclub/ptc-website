-- DB13 Newsletter files (club decision): an issue's PDF and cover may be in
-- public-media only while the issue is published. A published issue cannot
-- be unpublished, change a file path or be deleted while its public file
-- still exists (PT409 move_or_delete_public_file_first), the same rule as
-- people and photos. Fixtures: issue 1 is published with public paths
-- (newsletters/1.pdf, newsletters/1.jpg); issue 2 is a draft in private-media.

-- (a) A draft issue cannot point at public-media.
begin;
select tests.as_user(tests.admin_id());
select tests.throws($$insert into public.newsletters (issue_number, title, pdf_path) values (30, 'Draft', 'public-media/newsletters/30.pdf')$$,
                    '23514', 'DB13 a draft issue cannot have its PDF path in public-media');
select tests.throws($$insert into public.newsletters (issue_number, title, cover_path) values (31, 'Draft', 'public-media/newsletters/31.webp')$$,
                    '23514', 'DB13 a draft issue cannot have its cover path in public-media');
select tests.throws($$update public.newsletters set pdf_path = 'public-media/newsletters/2.pdf'
                       where id = '18000000-0000-4000-8000-000000000002'$$,
                    '23514', 'DB13 a draft issue cannot be moved to a public-media path while still a draft');
select tests.lives($$insert into public.newsletters (issue_number, title, pdf_path, published)
                      values (32, 'Live', 'public-media/newsletters/32.pdf', true)$$,
                   'DB13 a published issue can point at public-media');
select tests.lives($$insert into public.newsletters (issue_number, title, pdf_path) values (33, 'Draft', 'private-media/newsletters/33.pdf')$$,
                   'DB13 a draft issue can keep its files in private-media');
rollback;

-- (b) Uploads and moves into public-media need a published issue with that path.
begin;
-- issue 3: published in the row, file not yet uploaded
insert into public.newsletters (id, issue_number, title, pdf_path, published)
values ('18000000-0000-4000-8000-000000000003', 3, 'Issue Three', 'private-media/newsletters/3.pdf', false);
insert into storage.objects (bucket_id, name) values ('private-media', 'newsletters/3.pdf');
select tests.as_user(tests.admin_id());
select tests.throws($$insert into storage.objects (bucket_id, name) values ('public-media', 'newsletters/2.pdf')$$,
                    '42501', 'DB13 admin cannot upload a draft issue''s file to public-media');
select tests.throws($$update storage.objects set bucket_id = 'public-media' where bucket_id = 'private-media' and name = 'newsletters/3.pdf'$$,
                    '42501', 'DB13 admin cannot move a draft issue''s file into public-media');
-- publish order: row first (published, public path), then the file
select tests.lives($$update public.newsletters set published = true, pdf_path = 'public-media/newsletters/3.pdf'
                      where id = '18000000-0000-4000-8000-000000000003'$$,
                   'DB13 publishing: the row is saved first with the public path');
select tests.lives($$update storage.objects set bucket_id = 'public-media' where bucket_id = 'private-media' and name = 'newsletters/3.pdf'$$,
                   'DB13 publishing: then the file moves into public-media');
rollback;

-- (c) A published issue keeps its files until they leave public-media.
begin;
insert into storage.objects (bucket_id, name) values ('public-media', 'newsletters/1.pdf'), ('public-media', 'newsletters/1.jpg');
select tests.as_user(tests.admin_id());
select tests.throws($$update public.newsletters set published = false where id = '18000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB13 unpublishing is refused while the public files exist', 'move_or_delete_public_file_first');
select tests.throws($$update public.newsletters set pdf_path = 'public-media/newsletters/1-new.pdf'
                       where id = '18000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB13 changing the PDF path is refused while the public PDF exists', 'move_or_delete_public_file_first');
select tests.throws($$update public.newsletters set cover_path = null where id = '18000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB13 removing the cover path is refused while the public cover exists', 'move_or_delete_public_file_first');
select tests.throws($$delete from public.newsletters where id = '18000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB13 deleting the issue is refused while its public files exist', 'move_or_delete_public_file_first');
select tests.lives($$update public.newsletters set title = 'Issue One, corrected' where id = '18000000-0000-4000-8000-000000000001'$$,
                   'DB13 other edits still work while the public files exist');
select tests.as_owner();
select tests.throws($$delete from public.newsletters where id = '18000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB13 the rule holds for the database owner too', 'move_or_delete_public_file_first');
select tests.as_user(tests.admin_id());
-- only the cover is gone: changing the cover works, unpublishing still does not
select tests.lives($$delete from storage.objects where bucket_id = 'public-media' and name = 'newsletters/1.jpg'$$,
                   'DB13 admin can delete a public cover');
select tests.lives($$update public.newsletters set cover_path = null where id = '18000000-0000-4000-8000-000000000001'$$,
                   'DB13 the cover path can change once the public cover is gone');
select tests.throws($$update public.newsletters set published = false where id = '18000000-0000-4000-8000-000000000001'$$,
                    'PT409', 'DB13 unpublishing is still refused while the public PDF exists', 'move_or_delete_public_file_first');
-- the right order: move the PDF out, then unpublish and change the path
select tests.lives($$update storage.objects set bucket_id = 'private-media' where bucket_id = 'public-media' and name = 'newsletters/1.pdf'$$,
                   'DB13 admin can move the public PDF to private-media');
select tests.lives($$update public.newsletters set published = false, pdf_path = 'private-media/newsletters/1.pdf'
                      where id = '18000000-0000-4000-8000-000000000001'$$,
                   'DB13 the issue can be unpublished once its files have left public-media');
select tests.lives($$delete from public.newsletters where id = '18000000-0000-4000-8000-000000000001'$$,
                   'DB13 the issue can be deleted once its files have left public-media');
rollback;

-- (d) The guard reads storage with the owner's rights, sets search_path and is not callable by API roles.
do $$
begin
  perform tests.ok(exists (select 1 from pg_trigger t where t.tgname = 'guard_newsletter_files'
                             and t.tgrelid = 'public.newsletters'::regclass and not t.tgisinternal),
                   'DB13 newsletters has the file guard trigger');
  perform tests.ok(not has_function_privilege('anon', 'private.guard_newsletter_files()', 'execute')
                   and not has_function_privilege('authenticated', 'private.guard_newsletter_files()', 'execute'),
                   'DB13 API roles cannot call the guard function');
end $$;
