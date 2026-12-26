import { useEffect, useMemo, useState } from "react";
import { Check, ShieldAlert, X } from "lucide-react";
import { fetchRbacMatrix } from "../api";
import type { RbacMatrixResponse } from "../types";

export default function AccessControlView() {
  const [matrix, setMatrix] = useState<RbacMatrixResponse | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>("ap_manager");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchRbacMatrix()
      .then((res) => {
        if (active) {
          setMatrix(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load RBAC matrix.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const groups = useMemo(() => {
    if (!matrix) return [];
    const map = new Map<string, RbacMatrixResponse["permissions"]>();
    for (const perm of matrix.permissions) {
      const list = map.get(perm.group) ?? [];
      list.push(perm);
      map.set(perm.group, list);
    }
    return Array.from(map.entries());
  }, [matrix]);

  const activeRole = useMemo(
    () => matrix?.roles.find((r) => r.role === selectedRole) ?? null,
    [matrix, selectedRole]
  );

  const activeConflicts = useMemo(
    () => matrix?.sod_evaluation.find((e) => e.role === selectedRole)?.conflicts ?? [],
    [matrix, selectedRole]
  );

  if (loading && !matrix) {
    return <div className="h-48 border border-[#252F3D] bg-[#080F1D]" />;
  }

  if (error && !matrix) {
    return (
      <div className="border border-rose-500/40 bg-rose-950/20 px-5 py-4 text-xs text-rose-200">
        {error}
      </div>
    );
  }

  if (!matrix) return null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">
          Roles, Access & SoD Matrix
        </h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Enterprise role-based access policy blueprint and Segregation-of-Duties (SoD) controls across ingestion, approval, treasury staging, and governance.
        </p>
      </div>

      {/* Honest runtime disclaimer */}
      <div className="flex items-start gap-3 border border-amber-400/40 bg-amber-950/20 px-4 py-3 text-xs text-amber-100">
        <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
        <p>{matrix.notice}</p>
      </div>

      {/* Interactive role selector */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {matrix.roles.map((r) => {
          const isSelected = r.role === selectedRole;
          const conflicts = matrix.sod_evaluation.find((e) => e.role === r.role)?.conflicts.length ?? 0;
          return (
            <button
              key={r.role}
              type="button"
              onClick={() => setSelectedRole(r.role)}
              className={`border p-3 text-left transition-colors cursor-pointer ${
                isSelected
                  ? "border-[#C8A96B] bg-[#C8A96B]/10"
                  : "border-[#252F3D] bg-[#080F1D] hover:border-[#3A4A5E]"
              }`}
            >
              <p className={`text-xs font-semibold ${isSelected ? "text-[#C8A96B]" : "text-[#F4F3EF]"}`}>
                {r.label}
              </p>
              <p className="mt-1 text-[10px] font-mono text-[#929CAB]">
                {r.permissions.length} perms · {conflicts === 0 ? "SoD OK" : `${conflicts} conflict`}
              </p>
            </button>
          );
        })}
      </section>

      {activeRole && (
        <section className="border border-[#252F3D] bg-[#080F1D] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h3 className="text-base font-semibold text-[#F4F3EF]">{activeRole.label}</h3>
            <p className="text-xs text-[#AAB7C8]">{activeRole.description}</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-[#929CAB]">Approval Authority</p>
            <p className="font-mono text-xs text-[#C8A96B] mt-0.5">
              {activeRole.approval_ceiling_label}
            </p>
            <p className="mt-1 text-[11px] font-mono text-emerald-400">
              {activeConflicts.length === 0 ? "0 SoD Conflicts" : `${activeConflicts.length} SoD Conflict(s)`}
            </p>
          </div>
        </section>
      )}

      {/* Full permission matrix */}
      <section className="overflow-x-auto border border-[#252F3D]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
              <th className="py-2.5 px-4 font-medium min-w-[220px]">Permission</th>
              {matrix.roles.map((r) => (
                <th
                  key={r.role}
                  className={`py-2.5 px-3 font-medium text-center whitespace-nowrap ${
                    r.role === selectedRole ? "text-[#C8A96B]" : ""
                  }`}
                >
                  {r.label.split(" ")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
            {groups.map(([group, perms]) => (
              <tr key={group} className="contents">
                <tr className="bg-[#080F1D]/70">
                  <td
                    colSpan={matrix.roles.length + 1}
                    className="py-1.5 px-4 text-[10px] font-mono uppercase tracking-wider text-[#C8A96B]"
                  >
                    {group}
                  </td>
                </tr>
                {perms.map((perm) => (
                  <tr key={perm.key} className="hover:bg-[#101827]/60">
                    <td className="py-2 px-4">
                      <p className="text-[#F4F3EF]">{perm.label}</p>
                      <p className="text-[10px] font-mono text-[#647082]">{perm.key}</p>
                    </td>
                    {matrix.roles.map((r) => {
                      const allowed = r.permissions.includes(perm.key);
                      return (
                        <td
                          key={r.role}
                          className={`py-2 px-3 text-center ${
                            r.role === selectedRole ? "bg-[#C8A96B]/5" : ""
                          }`}
                        >
                          {allowed ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400 mx-auto" />
                          ) : (
                            <X className="w-3 h-3 text-[#3A4A5E] mx-auto" />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Segregation of duties rules */}
      <section className="space-y-3">
        <h3 className="text-xs font-semibold text-[#C8A96B]">
          Segregation of Duties (SoD) Rules ({matrix.sod_rules.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {matrix.sod_rules.map((rule) => (
            <div key={rule.id} className="border border-[#252F3D] bg-[#080F1D] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#F4F3EF]">
                  <span className="font-mono text-[#C8A96B] mr-2">{rule.id}</span>
                  {rule.title}
                </p>
                <span className="text-[10px] font-mono uppercase text-emerald-400">
                  Enforced in Policy
                </span>
              </div>
              <p className="text-xs text-[#929CAB] leading-relaxed">{rule.description}</p>
              <p className="text-[10px] font-mono text-[#D9E0E8]">
                Separates: {rule.conflicting_permissions[0]} ⇄ {rule.conflicting_permissions[1]}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
