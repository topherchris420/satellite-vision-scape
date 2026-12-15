#pragma once

// Pure controller shared between the UE Blueprint node and the WebAssembly build.
// Output is a lane offset and speed request. Only tyre forces and body contacts
// can turn either car. Back off if the target stops, escapes or gets alongside.
struct FCoastPlan
{
    float Lane;
    float Speed;
    bool Attack;
};

inline FCoastPlan PlanPursuit(float Gap, float Separation, float Lane, float Speed, float Side, float Cooldown)
{
    Side = Side < 0 ? -1.f : 1.f;
    if (Cooldown > 0 || Speed < 6 || Gap < 1.2f)
        return {Lane + Side * 2.5f, Speed > 9 ? Speed - 8 : 0, false};
    if (Gap > 55)
        return {Side * 1.85f, 46, false};

    float Across = Separation * Side;
    bool Attack = Gap < 4.35f && Across > 1.3f && Across < 3.6f;
    float Closing = Gap > 14 ? 10 : Gap > 6 ? 5 : 2.4f;
    if (Gap < 8 && Across < 1.95f)
        Closing = -1;
    float Aim = Attack ? 0.3f : 2.65f;
    return {Lane + Side * Aim, Speed + Closing, Attack};
}
