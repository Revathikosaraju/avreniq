import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { seedScale } from '../../scripts/seed-scale.mjs';
const url=process.env.AVRENIQ_TEST_DATABASE_URL;
test('medium and large synthetic datasets are complete and idempotent', {skip:!url && 'Set AVRENIQ_TEST_DATABASE_URL to a disposable server'},async()=>{
  const admin=new pg.Client({connectionString:url}); await admin.connect();
  const name='avreniq_scale_'+randomUUID().replaceAll('-',''); await admin.query('create database '+name);
  const target=new URL(url); target.pathname='/'+name; const db=new pg.Client({connectionString:target.href});
  try {
    await db.connect();
    for(const file of ['./supabase-fixture.sql','../../supabase/migrations/202612150001_placement_schema.sql','../../supabase/migrations/202612150002_placement_operations.sql','../../supabase/migrations/202612150003_public_registration.sql','../../supabase/migrations/202612150004_registration_details.sql','../../supabase/migrations/202612150005_workspace_reference_deletion.sql','../../supabase/migrations/202612150006_academic_recruitment_catalog.sql','../../supabase/migrations/202612150007_registration_review_workflow.sql','../../supabase/migrations/202612150008_workspace_queries.sql','../../supabase/migrations/202612150009_placement_notification_events.sql']) await db.query(await readFile(new URL(file,import.meta.url),'utf8'));
    for(const size of ['medium','large']){
      const result=await seedScale(db,size);
      await seedScale(db,size);
      for(const table of ['students','companies','jobs','applications']){
        const {rows:[row]}=await db.query('select count(*)::int total from public.'+table+' where organization_id=$1',[result.organizationId]);
        assert.equal(row.total,result[table],size+' '+table);
      }
    }
  } finally { await db.end(); await admin.query('drop database '+name); await admin.end(); }
});
