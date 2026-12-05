import Galaxy from "@/components/Galaxy";

export default function Home() {
  return (
    <main className="min-h-screen w-full relative overflow-x-hidden">
      {/* <Galaxy
        armsAngle={45}
        color="#faf2ca"
        density={0.1}
        opacity={0.9}
        className="absolute inset-0"
      /> */}
      <Galaxy className="absolute inset-0" />
    </main>
  );
}
