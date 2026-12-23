export default function SetupNotice() {
  return (
    <div className="mx-auto mt-16 max-w-xl px-4">
      <div className="panel panel-pad space-y-3">
        <h1 className="text-xl font-bold text-navy-800">Supabase әлі қосылмаған</h1>
        <p className="text-sm text-slate-600">
          Жүйе деректерді Supabase базасында сақтайды. <b>NEXT_PUBLIC_SUPABASE_URL</b> және <b>NEXT_PUBLIC_SUPABASE_ANON_KEY</b> параметрлерін
          <code className="mx-1 rounded bg-slate-100 px-1">.env.local</code> файлына (Vercel-де — Environment Variables бөліміне) енгізіңіз.
        </p>
        <p className="text-sm text-slate-600">Толық нұсқаулық: <b>README.md</b> файлындағы «Орнату» бөлімі.</p>
      </div>
    </div>
  )
}
