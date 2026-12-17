import { getDictionary } from "@/i18n/dictionaries";
import { members as getMembers, organisation as getOrganisation, signedInUser } from "@/lib/dashboard";
import { localeOf } from "../../../locale";
import { InviteForm, RemoveMemberButton, RoleForm } from "../../forms";
import { Avatar, Badge, PageTitle, Section, listClass } from "../../ui";

export default async function MembersPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/members">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const [me, organisation, { members, invitations }] = await Promise.all([
    signedInUser(lang, `/${lang}/dashboard/${id}/members`),
    getOrganisation(lang, id),
    getMembers(lang, id),
  ]);
  const owner = organisation.role === "owner";
  const m = t.dashboard.members;
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
  return (
    <>
      <PageTitle>{m.title}</PageTitle>
      <ul className={listClass}>
        {members.map((member) => {
          const self = member.user_id === me.id;
          return (
            <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="flex min-w-0 items-center gap-4">
                <Avatar name={member.name} />
                <div className="min-w-0">
                  <p className="font-medium">
                    {member.name}
                    {self && <span className="font-normal text-muted"> ({m.you})</span>}
                  </p>
                  <p className="truncate text-sm text-muted">{member.email}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {owner ? (
                  <RoleForm t={t} lang={lang} organisation={organisation.id} user={member.user_id} role={member.role} />
                ) : (
                  <Badge>{t.dashboard.roles[member.role]}</Badge>
                )}
                {(owner || self) && (
                  <RemoveMemberButton t={t} lang={lang} organisation={organisation.id} user={member.user_id} leave={self} />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {invitations.length > 0 && (
        <Section title={m.invitations}>
          <ul className="flex flex-col divide-y divide-line">
            {invitations.map((invitation) => (
              <li key={invitation.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{invitation.email}</span>
                <span className="flex items-center gap-3 text-sm text-muted">
                  <Badge>{t.dashboard.roles[invitation.role]}</Badge>
                  {m.expires.replace("{date}", date.format(new Date(invitation.expires_at)))}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {owner && (
        <div className="max-w-sm">
          <Section title={m.invite.title}>
            <InviteForm t={t} lang={lang} organisation={organisation.id} />
          </Section>
        </div>
      )}
    </>
  );
}
